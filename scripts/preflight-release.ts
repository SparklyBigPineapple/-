import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

const databasePath = path.resolve(process.argv[2] ?? 'data/project-hub.db')
const metadataPath = path.resolve('data/release/build-meta.json')
const seedCodes = [
  'CLOUD-NOTE',
  'PIXEL-FORGE',
  'METRIC-LENS',
  'CLI-DECK',
  'DOC-PILOT',
  'LOCAL-SCOPE',
] as const
const expectedCounts = {
  projects: 1,
  tags: 0,
  project_tags: 0,
  project_resources: 0,
}

const release = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as {
  build_id?: unknown
  source_hash?: unknown
}
if (typeof release.build_id !== 'string' || !release.build_id) {
  throw new Error('Release metadata has no build ID')
}
if (typeof release.source_hash !== 'string' || !/^[0-9a-f]{64}$/.test(release.source_hash)) {
  throw new Error('Release metadata has an invalid source hash')
}

const database = new Database(databasePath, { readonly: true, fileMustExist: true })
try {
  const counts = Object.fromEntries(
    Object.keys(expectedCounts).map((table) => [
      table,
      (database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count,
    ]),
  ) as Record<keyof typeof expectedCounts, number>
  for (const [table, expected] of Object.entries(expectedCounts)) {
    if (counts[table as keyof typeof expectedCounts] !== expected) {
      throw new Error(`Unexpected current count in ${table}`)
    }
  }

  const retainedProject = database.prepare(`
    SELECT id, project_code, name, default_url
    FROM projects WHERE project_code = 'ECMS'
  `).get() as { id: number; project_code: string; name: string; default_url: string } | undefined
  if (retainedProject?.id !== 39 || !retainedProject.default_url.includes('127.0.0.1:8080')) {
    throw new Error('The ECMS project is missing or changed')
  }
  const remainingSeeds = database.prepare(`
    SELECT project_code FROM projects
    WHERE project_code IN (${seedCodes.map(() => '?').join(',')})
  `).all(...seedCodes)
  if (remainingSeeds.length) {
    throw new Error('Demo seed projects still exist')
  }

  const tags = database.prepare(`
    SELECT t.id, t.normalized_name, COUNT(pt.project_id) AS association_count
    FROM tags t LEFT JOIN project_tags pt ON pt.tag_id = t.id
    GROUP BY t.id ORDER BY t.id
  `).all() as { id: number; normalized_name: string; association_count: number }[]
  if (new Set(tags.map((tag) => tag.normalized_name)).size !== tags.length) {
    throw new Error('Current tags contain duplicate normalized names')
  }

  const orphans = (database.prepare(`
    SELECT COUNT(*) AS count FROM project_tags pt
    LEFT JOIN projects p ON p.id = pt.project_id
    LEFT JOIN tags t ON t.id = pt.tag_id
    WHERE p.id IS NULL OR t.id IS NULL
  `).get() as { count: number }).count
  if (orphans !== 0) throw new Error('Current project-tag associations contain orphans')

  const tagTables = database.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name IN ('tags', 'project_tags') ORDER BY name
  `).all() as { name: string }[]
  if (tagTables.map((table) => table.name).join(',') !== 'project_tags,tags') {
    throw new Error('Normalized tag tables are missing')
  }
  const tagIndexes = database.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'index' AND name IN ('idx_tags_updated', 'idx_project_tags_tag')
    ORDER BY name
  `).all() as { name: string }[]
  if (tagIndexes.length !== 2) throw new Error('Normalized tag indexes are missing')

  const integrityCheck = database.pragma('integrity_check')
  const foreignKeyCheck = database.pragma('foreign_key_check')
  if (JSON.stringify(integrityCheck) !== JSON.stringify([{ integrity_check: 'ok' }])) {
    throw new Error('Current SQLite integrity_check failed')
  }
  if (foreignKeyCheck.length !== 0) throw new Error('Current SQLite foreign_key_check is not empty')

  console.log(JSON.stringify({
    status: 'passed',
    build: release,
    databaseFile: path.basename(databasePath),
    databaseSha256: crypto.createHash('sha256').update(fs.readFileSync(databasePath)).digest('hex'),
    counts,
    seedCodes,
    retainedProject,
    currentTagSnapshot: { tags: tags.length, associations: counts.project_tags },
    duplicateNormalizedTags: 0,
    orphanAssociations: orphans,
    integrityCheck,
    foreignKeyCheck,
  }, null, 2))
} finally {
  database.close()
}
