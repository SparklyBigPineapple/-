import Database from 'better-sqlite3'

const databasePath = process.argv[2]
if (!databasePath) throw new Error('Usage: tsx scripts/remove-demo-projects.ts <database-path>')

const seedCodes = ['CLOUD-NOTE', 'PIXEL-FORGE', 'METRIC-LENS', 'CLI-DECK', 'DOC-PILOT', 'LOCAL-SCOPE']
const placeholders = seedCodes.map(() => '?').join(', ')
const database = new Database(databasePath)
database.pragma('foreign_keys = ON')

try {
  const result = database.transaction(() => {
    const seeds = database.prepare(`
      SELECT id, project_code, name FROM projects
      WHERE project_code IN (${placeholders}) ORDER BY id
    `).all(...seedCodes) as { id: number; project_code: string; name: string }[]
    if (seeds.length !== seedCodes.length) {
      throw new Error(`Expected ${seedCodes.length} seed projects; found ${seeds.length}`)
    }

    const ecms = database.prepare(`
      SELECT id, project_code FROM projects
      WHERE project_code = 'ECMS'
        AND (lower(default_url) LIKE '%127.0.0.1:8080%' OR lower(default_url) LIKE '%localhost:8080%')
    `).get() as { id: number; project_code: string } | undefined
    if (!ecms) throw new Error('ECMS preservation guard failed')

    const deleted = database.prepare(`
      DELETE FROM projects WHERE project_code IN (${placeholders})
    `).run(...seedCodes)
    if (deleted.changes !== seedCodes.length) {
      throw new Error(`Expected to delete ${seedCodes.length} projects; deleted ${deleted.changes}`)
    }

    const unusedTags = database.prepare(`
      DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM project_tags)
    `).run()
    database.prepare(`
      INSERT INTO activity_logs (action, detail) VALUES (?, ?)
    `).run('DEMO_DATA_REMOVED', '移除 6 条演示项目，仅保留 ECMS 真实项目')

    return {
      removedProjects: seeds,
      removedTags: unusedTags.changes,
      preservedEcmsId: ecms.id,
    }
  }).immediate()

  const tables = [
    'projects',
    'tags',
    'project_tags',
    'project_resources',
    'access_logs',
    'health_checks',
    'activity_logs',
    'categories',
  ]
  const counts = Object.fromEntries(tables.map((table) => [
    table,
    (database.prepare(`SELECT COUNT(*) count FROM ${table}`).get() as { count: number }).count,
  ]))
  const projects = database.prepare(`
    SELECT id, project_code, name, default_url FROM projects ORDER BY id
  `).all()
  const orphanCount = (database.prepare(`
    SELECT
      (SELECT COUNT(*) FROM project_tags pt
        LEFT JOIN projects p ON p.id = pt.project_id
        LEFT JOIN tags t ON t.id = pt.tag_id
        WHERE p.id IS NULL OR t.id IS NULL)
      + (SELECT COUNT(*) FROM project_resources r
        LEFT JOIN projects p ON p.id = r.project_id
        WHERE p.id IS NULL)
      AS count
  `).get() as { count: number }).count
  const integrity = database.pragma('integrity_check', { simple: true })
  const foreignKeyIssues = database.pragma('foreign_key_check')

  if (
    projects.length !== 1
    || (projects[0] as { id: number }).id !== result.preservedEcmsId
    || (projects[0] as { project_code: string }).project_code !== 'ECMS'
    || integrity !== 'ok'
    || foreignKeyIssues.length
    || orphanCount
  ) {
    throw new Error('Post-deletion data integrity verification failed')
  }

  console.log(JSON.stringify({ result, counts, projects, integrity, foreignKeyIssues, orphanCount }, null, 2))
} finally {
  database.close()
}
