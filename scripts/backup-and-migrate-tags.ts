import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { auditLegacyTags } from './tag-data-audit'
import { migrateLegacyTags } from '../server/tag-migration'

const databasePath = path.resolve(process.argv[2] ?? 'data/project-hub.db')
const seedCodes = ['CLOUD-NOTE', 'PIXEL-FORGE', 'METRIC-LENS', 'CLI-DECK', 'DOC-PILOT', 'LOCAL-SCOPE']

function fail(message: string): never {
  throw new Error(message)
}

function count(database: Database.Database, sql: string, values: unknown[] = []) {
  return (database.prepare(sql).get(...values) as { count: number }).count
}

function schemaSnapshot(database: Database.Database) {
  return database.prepare(`
    SELECT type, name, sql FROM sqlite_master
    WHERE name IN ('tags', 'project_tags', 'idx_project_tags_tag', 'idx_tags_updated',
      'idx_projects_favorite_updated', 'idx_projects_category_updated', 'idx_projects_recent')
      AND sql IS NOT NULL ORDER BY type, name
  `).all()
}

function verifyIntegrity(database: Database.Database) {
  if (database.pragma('integrity_check', { simple: true }) !== 'ok') fail('数据库完整性检查失败')
  if ((database.pragma('foreign_key_check') as unknown[]).length) fail('数据库外键检查失败')
}

function verifySeeds(database: Database.Database) {
  const countProjects = count(database, 'SELECT COUNT(*) count FROM projects')
  const countSeeds = (database.prepare(
    `SELECT COUNT(*) count FROM projects WHERE project_code IN (${seedCodes.map(() => '?').join(',')})`,
  ).get(...seedCodes) as { count: number }).count
  if (countProjects !== 6 || countSeeds !== 6) {
    fail(`种子项目数量异常：项目 ${countProjects}，种子 ${countSeeds}`)
  }
}

if (!fs.existsSync(databasePath)) fail(`数据库不存在：${databasePath}`)

const backupDirectory = path.join(path.dirname(databasePath), 'backups')
fs.mkdirSync(backupDirectory, { recursive: true })
const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupPath = path.join(backupDirectory, `project-hub-before-tags-${timestamp}.db`)
const reportPath = path.join(backupDirectory, `tag-migration-${timestamp}.json`)

const database = new Database(databasePath)
database.pragma('foreign_keys = ON')
database.pragma('busy_timeout = 5000')
verifyIntegrity(database)
verifySeeds(database)

const beforeAudit = auditLegacyTags(database)
const beforeProjectTags: { id: number; tags: string }[] = database.prepare(
  'SELECT id, tags FROM projects ORDER BY id',
).all() as { id: number; tags: string }[]
verifyIntegrity(database)

const existingTables = count(
  database,
  "SELECT COUNT(*) count FROM sqlite_master WHERE type = 'table' AND name IN ('tags', 'project_tags')",
)
if (existingTables !== 0 && existingTables !== 2) fail('标签表结构不完整，已停止迁移')
database.pragma('wal_checkpoint(TRUNCATE)')

await database.backup(backupPath)
const backup = new Database(backupPath, { readonly: true, fileMustExist: true })
try {
  verifyIntegrity(backup)
  verifySeeds(backup)
  if (count(backup, 'SELECT COUNT(*) count FROM projects') !== count(database, 'SELECT COUNT(*) count FROM projects')) {
    fail('备份与在线数据库的项目数量不一致')
  }
  const backupProjects = backup.prepare(
    'SELECT id, project_code, name, tags, category_id, favorite, archived FROM projects ORDER BY id',
  ).all()
  const onlineProjects = database.prepare(
    'SELECT id, project_code, name, tags, category_id, favorite, archived FROM projects ORDER BY id',
  ).all()
  if (JSON.stringify(backupProjects) !== JSON.stringify(onlineProjects)) fail('备份与在线数据库的项目快照不一致')
} finally {
  backup.close()
}

let migration: ReturnType<typeof migrateLegacyTags> | undefined
try {
  migration = migrateLegacyTags(database)
  verifyIntegrity(database)
  verifySeeds(database)

  const legacyFieldDefinition = database.prepare(`
    SELECT type, name FROM pragma_table_info('projects') WHERE name = 'tags'
  `).get()
  if (!legacyFieldDefinition) fail('迁移后 projects.tags 兼容字段缺失')
  const afterProjects = database.prepare(
    'SELECT id, project_code, name, tags, category_id, favorite, archived FROM projects ORDER BY id',
  ).all() as { id: number; tags: string }[]
  if (afterProjects.length !== beforeProjectTags.length) fail('迁移后项目数量发生变化')
  if (JSON.stringify(afterProjects.map((row) => row.id)) !== JSON.stringify(beforeProjectTags.map((row) => row.id))) {
    fail('迁移后项目 ID 发生变化')
  }
  if (count(database, 'SELECT COUNT(*) count FROM tags') !== beforeAudit.uniqueNormalizedTags) {
    fail('迁移后标签实体数量与迁移前唯一标签数量不一致')
  }
  const sourceAssociationCount = (database.prepare(`
    SELECT COALESCE(SUM(json_array_length(tags)), 0) count FROM projects
  `).get() as { count: number }).count
  if (count(database, 'SELECT COUNT(*) count FROM project_tags') !== sourceAssociationCount) {
    fail('迁移后项目标签关联数量异常')
  }
  if (count(database, "SELECT COUNT(*) count FROM tags WHERE normalized_name = ''") !== 0) fail('迁移后存在空标签')
  if (count(database, `
    SELECT COUNT(*) count FROM project_tags pt
    LEFT JOIN projects p ON p.id = pt.project_id LEFT JOIN tags t ON t.id = pt.tag_id
    WHERE p.id IS NULL OR t.id IS NULL
  `) !== 0) fail('迁移后存在孤立关联')

  const afterAudit = auditLegacyTags(database)
  if (afterAudit.uniqueNormalizedTags !== beforeAudit.uniqueNormalizedTags) fail('兼容字段中的唯一标签数发生变化')
  if (afterAudit.problems.length) fail('迁移后兼容字段存在异常数据')

  const report = {
    databasePath,
    backupPath,
    before: {
      projectCount: beforeAudit.projectCount,
      rawTagItems: beforeAudit.rawTagItems,
      uniqueNormalizedTags: beforeAudit.uniqueNormalizedTags,
      problems: beforeAudit.problems,
    },
    migration,
    after: {
      projectCount: count(database, 'SELECT COUNT(*) count FROM projects'),
      tagCount: count(database, 'SELECT COUNT(*) count FROM tags'),
      projectTagCount: count(database, 'SELECT COUNT(*) count FROM project_tags'),
      seedProjects: count(database, 'SELECT COUNT(*) count FROM projects WHERE project_code IN (?, ?, ?, ?, ?, ?)', seedCodes),
      compatibilityTagItems: afterAudit.rawTagItems,
      compatibilityUniqueTags: afterAudit.uniqueNormalizedTags,
      compatibilityProblems: afterAudit.problems,
      schema: schemaSnapshot(database),
    },
  }

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ ...report, reportPath }, null, 2))
} catch (error) {
  fs.writeFileSync(reportPath, JSON.stringify({
    status: 'failed',
    databasePath,
    backupPath,
    error: error instanceof Error ? error.message : String(error),
    migration,
  }, null, 2))
  throw error
} finally {
  database.close()
}
