import Database from 'better-sqlite3'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const seedCodes = ['CLOUD-NOTE', 'PIXEL-FORGE', 'METRIC-LENS', 'CLI-DECK', 'DOC-PILOT', 'LOCAL-SCOPE']
const databasePath = path.resolve(process.argv[2] ?? 'data/project-hub.db')
const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDirectory = path.join(path.dirname(databasePath), 'backups')
const backupPath = path.join(backupDirectory, `project-hub-before-stage4-${timestamp}.db`)
const manifestPath = path.join(backupDirectory, `stage4-release-backup-${timestamp}.json`)

function fail(message: string): never {
  throw new Error(message)
}

function count(database: Database.Database, sql: string) {
  return (database.prepare(sql).get() as { count: number }).count
}

function seedRows(database: Database.Database) {
  return database.prepare(`
    SELECT id, project_code, name, category_id, favorite, featured, archived, status, updated_at
    FROM projects WHERE project_code IN (${seedCodes.map(() => '?').join(',')}) ORDER BY id
  `).all(...seedCodes)
}

function verify(database: Database.Database) {
  const tables = database.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('tags', 'project_tags') ORDER BY name",
  ).all() as { name: string }[]
  if (tables.length !== 2) fail('标签表结构不完整')
  if (database.pragma('integrity_check', { simple: true }) !== 'ok') fail('integrity_check 未通过')
  if ((database.pragma('foreign_key_check') as unknown[]).length) fail('foreign_key_check 未通过')
  if (count(database, 'SELECT COUNT(*) count FROM projects') !== 1) fail('项目总数不是 1')
  if (seedRows(database).length) fail('演示项目仍然存在')
  if (count(database, "SELECT COUNT(*) count FROM projects WHERE project_code = 'ECMS'") !== 1) {
    fail('ECMS 项目不完整')
  }
  if (count(database, 'SELECT COUNT(*) count FROM tags') !== 0) fail('标签总数不是 0')
  if (count(database, 'SELECT COUNT(*) count FROM project_tags') !== 0) fail('项目标签关联总数不是 0')
  if (count(database, 'SELECT COUNT(*) count FROM (SELECT normalized_name FROM tags GROUP BY normalized_name HAVING COUNT(*) > 1)')) {
    fail('存在重复标签')
  }
  if (count(database, `SELECT COUNT(*) count FROM project_tags pt
    LEFT JOIN projects p ON p.id = pt.project_id LEFT JOIN tags t ON t.id = pt.tag_id
    WHERE p.id IS NULL OR t.id IS NULL`)) fail('存在孤立关联')
}

function fileHash(filePath: string) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

if (!fs.existsSync(databasePath)) fail(`数据库不存在：${databasePath}`)
if (fs.existsSync(backupPath) || fs.existsSync(manifestPath)) fail('备份目标已存在，拒绝覆盖')
fs.mkdirSync(backupDirectory, { recursive: true })

const source = new Database(databasePath)
source.pragma('busy_timeout = 10000')
try {
  verify(source)
  const sourceSeeds = seedRows(source)
  const sourceCounts = {
    projects: count(source, 'SELECT COUNT(*) count FROM projects'),
    tags: count(source, 'SELECT COUNT(*) count FROM tags'),
    projectTags: count(source, 'SELECT COUNT(*) count FROM project_tags'),
    resources: count(source, 'SELECT COUNT(*) count FROM project_resources'),
  }
  await source.backup(backupPath)

  const backup = new Database(backupPath, { readonly: true, fileMustExist: true })
  try {
    verify(backup)
    if (JSON.stringify(seedRows(backup)) !== JSON.stringify(sourceSeeds)) fail('备份与在线数据库的种子快照不一致')
    const backupCounts = {
      projects: count(backup, 'SELECT COUNT(*) count FROM projects'),
      tags: count(backup, 'SELECT COUNT(*) count FROM tags'),
      projectTags: count(backup, 'SELECT COUNT(*) count FROM project_tags'),
      resources: count(backup, 'SELECT COUNT(*) count FROM project_resources'),
    }
    if (JSON.stringify(backupCounts) !== JSON.stringify(sourceCounts)) fail('备份与在线数据库的业务计数不一致')

    const manifest = {
      status: 'verified',
      createdAt: new Date().toISOString(),
      databasePath,
      backupPath,
      backupBytes: fs.statSync(backupPath).size,
      backupSha256: fileHash(backupPath),
      sourceCounts,
      backupCounts,
      seedCodes,
      integrityCheck: backup.pragma('integrity_check'),
      foreignKeyCheck: backup.pragma('foreign_key_check'),
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), { flag: 'wx' })
    console.log(JSON.stringify({ ...manifest, manifestPath }, null, 2))
  } finally {
    backup.close()
  }
} finally {
  source.close()
}
