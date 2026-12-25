import Database from 'better-sqlite3'
import path from 'node:path'

export interface LegacyTagAudit {
  projectCount: number
  rawTagItems: number
  uniqueNormalizedTags: number
  tags: {
    normalized: string
    display: string
    projects: number[]
    variants: string[]
  }[]
  problems: {
    projectId: number
    projectCode: string
    reason: 'invalid-json' | 'not-array' | 'blank' | 'too-long' | 'duplicate-association'
    value: string
  }[]
}

function normalizeTagName(value: string) {
  return value.trim().normalize('NFKC').toLocaleLowerCase('en-US')
}

export function auditLegacyTags(database: Database.Database): LegacyTagAudit {
  const rows = database.prepare(
    'SELECT id, project_code, tags FROM projects ORDER BY id',
  ).all() as { id: number; project_code: string; tags: string }[]
  const tags = new Map<string, LegacyTagAudit['tags'][number]>()
  const problems: LegacyTagAudit['problems'] = []
  let rawTagItems = 0

  for (const row of rows) {
    let parsed: unknown
    try {
      parsed = JSON.parse(String(row.tags ?? '[]'))
    } catch {
      problems.push({
        projectId: row.id,
        projectCode: row.project_code,
        reason: 'invalid-json',
        value: String(row.tags ?? ''),
      })
      continue
    }
    if (!Array.isArray(parsed)) {
      problems.push({
        projectId: row.id,
        projectCode: row.project_code,
        reason: 'not-array',
        value: String(row.tags ?? ''),
      })
      continue
    }

    const associations = new Set<string>()
    for (const item of parsed) {
      rawTagItems++
      const display = String(item ?? '').trim()
      const normalized = normalizeTagName(display)
      if (!normalized) {
        problems.push({
          projectId: row.id,
          projectCode: row.project_code,
          reason: 'blank',
          value: display,
        })
        continue
      }
      if (display.length > 40) {
        problems.push({
          projectId: row.id,
          projectCode: row.project_code,
          reason: 'too-long',
          value: display,
        })
        continue
      }
      if (associations.has(normalized)) {
        problems.push({
          projectId: row.id,
          projectCode: row.project_code,
          reason: 'duplicate-association',
          value: display,
        })
        continue
      }
      associations.add(normalized)
      const existing = tags.get(normalized)
      if (existing) {
        existing.projects.push(row.id)
        if (!existing.variants.includes(display)) existing.variants.push(display)
      } else {
        tags.set(normalized, {
          normalized,
          display,
          projects: [row.id],
          variants: [display],
        })
      }
    }
  }

  return {
    projectCount: rows.length,
    rawTagItems,
    uniqueNormalizedTags: tags.size,
    tags: [...tags.values()].sort((a, b) => a.display.localeCompare(b.display, 'zh-CN')),
    problems,
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const databasePath = path.resolve(process.argv[2] ?? 'data/project-hub.db')
  const database = new Database(databasePath, { readonly: true, fileMustExist: true })
  const result = auditLegacyTags(database)
  console.log(JSON.stringify(result, null, 2))
  database.close()
}
