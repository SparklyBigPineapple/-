import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

const sourcePath = path.resolve(process.argv[2] ?? 'data/project-hub.db')
const targetDirectory = path.resolve(process.argv[3] ?? '.stage4-isolation')
const targetPath = path.join(targetDirectory, 'project-hub.db')

function sha256(filePath: string) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

if (!fs.existsSync(sourcePath)) throw new Error(`Source database does not exist: ${sourcePath}`)
if (fs.existsSync(targetPath)) throw new Error(`Refusing to overwrite isolation database: ${targetPath}`)
fs.mkdirSync(targetDirectory, { recursive: true })

const source = new Database(sourcePath)
source.pragma('busy_timeout = 10000')
try {
  await source.backup(targetPath)
} finally {
  source.close()
}

const check = new Database(targetPath, { readonly: true, fileMustExist: true })
try {
  const integrity = check.pragma('integrity_check', { simple: true })
  const foreignKeys = check.pragma('foreign_key_check')
  assert.equal(integrity, 'ok')
  assert.equal(foreignKeys.length, 0)
  const counts = {
    projects: (check.prepare('SELECT COUNT(*) count FROM projects').get() as { count: number }).count,
    tags: (check.prepare('SELECT COUNT(*) count FROM tags').get() as { count: number }).count,
    associations: (check.prepare('SELECT COUNT(*) count FROM project_tags').get() as { count: number }).count,
  }
  const retainedProjects = check.prepare(
    "SELECT project_code FROM projects WHERE project_code = 'ECMS'",
  ).all()
  assert.equal(counts.projects, 1)
  assert.equal(counts.tags, 0)
  assert.equal(counts.associations, 0)
  assert.equal(retainedProjects.length, 1)
  console.log(JSON.stringify({
    source: path.basename(sourcePath),
    target: targetPath,
    sha256: sha256(targetPath),
    integrity,
    foreignKeys,
    counts,
  }, null, 2))
} finally {
  check.close()
}
