import type Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { auditLegacyTags } from '../scripts/tag-data-audit'
import { normalizeTagName, projectTags, recommendedTagColor, syncLegacyProjectTags } from './tags'

export interface TagMigrationReport {
  alreadyMigrated: boolean
  legacyProjectCount: number
  legacyTagItemCount: number
  tagCount: number
  projectTagCount: number
  legacyChecksum: string
  legacyChecksumAfterMigration: string
  skippedItems: number
}

function tagsSchema(database: Database.Database) {
  return database.prepare(`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('tags', 'project_tags')
  `).all() as { name: string }[]
}

function legacyChecksum(database: Database.Database) {
  const rows = database.prepare('SELECT id, tags FROM projects ORDER BY id').all() as
    { id: number; tags: string }[]
  return checksumRows(rows)
}

function checksumRows(rows: { id: number; tags: string }[]) {
  return createHash('sha256')
    .update(JSON.stringify(rows.map((row) => [row.id, row.tags])))
    .digest('hex')
}

export function parseLegacyTagList(value: unknown) {
  try {
    const parsed = JSON.parse(String(value ?? '[]'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function ensureTagTables(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS project_tags (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, tag_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_tags_tag ON project_tags(tag_id, project_id);
    CREATE INDEX IF NOT EXISTS idx_tags_updated ON tags(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_favorite_updated ON projects(favorite, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_category_updated ON projects(category_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_recent ON projects(last_opened_at DESC)
      WHERE last_opened_at IS NOT NULL AND archived = 0;
  `)
}

export function reconcileLegacyProjectTags(database: Database.Database) {
  const rows = database.prepare('SELECT id, tags FROM projects ORDER BY id').all() as
    { id: number; tags: string }[]
  const findTag = database.prepare('SELECT id FROM tags WHERE normalized_name = ?')
  const insertTag = database.prepare(
    'INSERT INTO tags (name, normalized_name, color, description) VALUES (?, ?, ?, ?)',
  )
  const insertAssociation = database.prepare(
    'INSERT OR IGNORE INTO project_tags (project_id, tag_id) VALUES (?, ?)',
  )

  for (const row of rows) {
    const parsed = parseLegacyTagList(row.tags)
    const normalizedSeen = new Set<string>()
    for (const item of parsed) {
      const name = String(item ?? '').trim()
      const normalized = normalizeTagName(name)
      if (!normalized || name.length > 40 || normalizedSeen.has(normalized)) continue
      normalizedSeen.add(normalized)
      const existing = findTag.get(normalized) as { id: number } | undefined
      const tagId = existing?.id ?? Number(insertTag.run(
        name, normalized, recommendedTagColor(normalized), '',
      ).lastInsertRowid)
      insertAssociation.run(row.id, tagId)
    }
    const currentTags = JSON.stringify(projectTags(database, row.id).map((tag) => tag.name))
    database.prepare('UPDATE projects SET tags = ? WHERE id = ?').run(currentTags, row.id)
  }
}

function collectReport(
  database: Database.Database,
  alreadyMigrated: boolean,
  skippedItems: number,
  baseline?: Omit<TagMigrationReport, 'alreadyMigrated'>,
) {
  if (baseline) return { ...baseline, alreadyMigrated }
  const audit = auditLegacyTags(database)
  const projectCount = (database.prepare('SELECT COUNT(*) count FROM projects').get() as { count: number }).count
  const tagCount = (database.prepare('SELECT COUNT(*) count FROM tags').get() as { count: number }).count
  const projectTagCount = (database.prepare('SELECT COUNT(*) count FROM project_tags').get() as { count: number }).count
  return {
    alreadyMigrated,
    legacyProjectCount: projectCount,
    legacyTagItemCount: audit.rawTagItems,
    tagCount,
    projectTagCount,
    legacyChecksum: legacyChecksum(database),
    legacyChecksumAfterMigration: legacyChecksum(database),
    skippedItems,
  }
}

export function migrateLegacyTags(database: Database.Database): TagMigrationReport {
  const existing = tagsSchema(database)
  if (existing.length && existing.length !== 2) {
    throw new Error('标签表结构不完整，已停止迁移')
  }
  if (existing.length === 2) {
    const orphanCount = (database.prepare(`
      SELECT (SELECT COUNT(*) FROM project_tags pt LEFT JOIN projects p ON p.id = pt.project_id WHERE p.id IS NULL)
        + (SELECT COUNT(*) FROM project_tags pt LEFT JOIN tags t ON t.id = pt.tag_id WHERE t.id IS NULL) count
    `).get() as { count: number }).count
    if (orphanCount) throw new Error('标签关联存在孤立记录')
    const integrity = database.pragma('integrity_check') as { integrity_check: string }[]
    if (integrity[0]?.integrity_check !== 'ok') throw new Error('数据库完整性检查失败')
    return collectReport(database, true, 0)
  }

  const audit = auditLegacyTags(database)
  const legacyRows = database.prepare('SELECT id, tags FROM projects ORDER BY id').all() as
    { id: number; tags: string }[]
  const checksumBefore = checksumRows(legacyRows)
  const skippedItems = audit.problems.filter((problem) => problem.reason !== 'duplicate-association').length
  try {
    database.transaction(() => {
      ensureTagTables(database)
      reconcileLegacyProjectTags(database)
      const tagCount = (database.prepare('SELECT COUNT(*) count FROM tags').get() as { count: number }).count
      if (tagCount !== audit.uniqueNormalizedTags) throw new Error('迁移后标签实体数量不一致')
      const orphanCount = (database.prepare(`
        SELECT (SELECT COUNT(*) FROM project_tags pt LEFT JOIN projects p ON p.id = pt.project_id WHERE p.id IS NULL)
          + (SELECT COUNT(*) FROM project_tags pt LEFT JOIN tags t ON t.id = pt.tag_id WHERE t.id IS NULL) count
      `).get() as { count: number }).count
      if (orphanCount) throw new Error('迁移产生了孤立标签关联')
      const foreignKeyErrors = database.pragma('foreign_key_check') as unknown[]
      if (foreignKeyErrors.length) throw new Error('迁移后外键检查失败')
      if (database.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('迁移后完整性检查失败')
      for (const row of database.prepare('SELECT id FROM projects').all() as { id: number }[]) {
        syncLegacyProjectTags(database, row.id)
      }
    }).immediate()
  } catch (error) {
    throw error
  }

  return collectReport(database, false, skippedItems, {
    legacyProjectCount: audit.projectCount,
    legacyTagItemCount: audit.rawTagItems,
    tagCount: (database.prepare('SELECT COUNT(*) count FROM tags').get() as { count: number }).count,
    projectTagCount: (database.prepare('SELECT COUNT(*) count FROM project_tags').get() as { count: number }).count,
    legacyChecksum: checksumBefore,
    legacyChecksumAfterMigration: legacyChecksum(database),
    skippedItems,
  })
}
