import Database from 'better-sqlite3'

const database = new Database('data/project-hub.db', { readonly: true })

const schema = database.prepare(`
  SELECT type, name, sql FROM sqlite_master
  WHERE type IN ('table', 'index') AND sql IS NOT NULL
  ORDER BY type DESC, name
`).all()
const integrity = database.pragma('integrity_check')
const foreignKeys = database.pragma('foreign_key_check')
const projects = database.prepare(`
  SELECT id, project_code, name, category_id, favorite, featured, archived, status
  FROM projects ORDER BY id
`).all()

console.log(JSON.stringify({ schema, integrity, foreignKeys, projects }, null, 2))
database.close()
