import Database from 'better-sqlite3'
import path from 'node:path'

const databasePath = path.resolve(process.argv[2] ?? 'data/project-hub.db')
const seedCodes = ['CLOUD-NOTE', 'PIXEL-FORGE', 'METRIC-LENS', 'CLI-DECK', 'DOC-PILOT', 'LOCAL-SCOPE']
const database = new Database(databasePath, { readonly: true, fileMustExist: true })

function count(sql: string, values: unknown[] = []) {
  return (database.prepare(sql).get(...values) as { count: number }).count
}

try {
  const report = {
    databasePath,
    sqliteVersion: (database.prepare('SELECT sqlite_version() version').get() as { version: string }).version,
    projectCount: count('SELECT COUNT(*) count FROM projects'),
    seedProjects: count(
      'SELECT COUNT(*) count FROM projects WHERE project_code IN (?, ?, ?, ?, ?, ?)',
      seedCodes,
    ),
    tagCount: count('SELECT COUNT(*) count FROM tags'),
    projectTagCount: count('SELECT COUNT(*) count FROM project_tags'),
    duplicateNormalizedTags: count(`
      SELECT COUNT(*) count FROM (
        SELECT normalized_name FROM tags GROUP BY normalized_name HAVING COUNT(*) > 1
      )
    `),
    orphanAssociations: count(`
      SELECT COUNT(*) count FROM project_tags pt
      LEFT JOIN projects p ON p.id = pt.project_id
      LEFT JOIN tags t ON t.id = pt.tag_id
      WHERE p.id IS NULL OR t.id IS NULL
    `),
    duplicateAssociations: count(`
      SELECT COUNT(*) count FROM (
        SELECT project_id, tag_id FROM project_tags
        GROUP BY project_id, tag_id HAVING COUNT(*) > 1
      )
    `),
    legacyColumn: database.prepare(
      "SELECT name, type FROM pragma_table_info('projects') WHERE name = 'tags'",
    ).get(),
    tagTable: database.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tags'",
    ).get(),
    projectTagTable: database.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'project_tags'",
    ).get(),
    indexes: database.prepare(`
      SELECT name, tbl_name, sql FROM sqlite_master
      WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name
    `).all(),
    seedRows: database.prepare(`
      SELECT id, project_code, name, tags, category_id, favorite, archived
      FROM projects WHERE project_code IN (?, ?, ?, ?, ?, ?) ORDER BY id
    `).all(...seedCodes),
    integrityCheck: database.pragma('integrity_check', { simple: true }),
    foreignKeyCheck: database.pragma('foreign_key_check'),
  }
  console.log(JSON.stringify(report, null, 2))
} finally {
  database.close()
}
