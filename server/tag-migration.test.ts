import assert from 'node:assert/strict'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { migrateLegacyTags, reconcileLegacyProjectTags } from './tag-migration'
import { normalizeTagName } from './tags'

function databaseFixture() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec(`
    CREATE TABLE projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      archived INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_opened_at TEXT,
      favorite INTEGER NOT NULL DEFAULT 0,
      category_id INTEGER
    );
    INSERT INTO projects (project_code, name, tags) VALUES
      ('ONE', 'One', '[" Vue ", "vue", "", "中文标签", "Markdown"]'),
      ('TWO', 'Two', '["markdown", "后端", null]'),
      ('BROKEN', 'Broken', 'not-json');
  `)
  return db
}

test('legacy tag migration preserves projects and canonicalizes JSON tags', () => {
  const database = databaseFixture()
  const beforeProjects = database.prepare('SELECT id, project_code, name FROM projects ORDER BY id').all()
  const report = migrateLegacyTags(database)

  assert.equal(report.alreadyMigrated, false)
  assert.equal(report.legacyProjectCount, 3)
  assert.equal(report.legacyTagItemCount, 8)
  assert.equal(report.tagCount, 4)
  assert.equal(report.projectTagCount, 5)
  assert.match(report.legacyChecksum, /^[a-f0-9]{64}$/)
  assert.match(report.legacyChecksumAfterMigration, /^[a-f0-9]{64}$/)
  assert.deepEqual(database.prepare('SELECT id, project_code, name FROM projects ORDER BY id').all(), beforeProjects)
  assert.equal((database.prepare('SELECT COUNT(*) count FROM tags WHERE normalized_name = ?').get('vue') as { count: number }).count, 1)
  assert.equal((database.prepare('SELECT COUNT(*) count FROM tags WHERE normalized_name = ?').get('markdown') as { count: number }).count, 1)
  assert.equal(database.pragma('integrity_check', { simple: true }), 'ok')
  assert.deepEqual(database.pragma('foreign_key_check'), [])

  const afterJson = database.prepare('SELECT id, tags FROM projects ORDER BY id').all() as
    { id: number; tags: string }[]
  assert.deepEqual(JSON.parse(afterJson[0].tags).sort(), ['Markdown', 'Vue', '中文标签'].sort())
  assert.deepEqual(JSON.parse(afterJson[1].tags).sort(), ['Markdown', '后端'].sort())
  assert.deepEqual(JSON.parse(afterJson[2].tags), [])

  const repeat = migrateLegacyTags(database)
  assert.equal(repeat.alreadyMigrated, true)
  assert.equal(repeat.tagCount, 4)
  assert.equal(repeat.projectTagCount, 5)
  database.close()
})

test('invalid and duplicate legacy tags do not create duplicate entities or fail the migration', () => {
  const database = databaseFixture()
  migrateLegacyTags(database)
  assert.equal(normalizeTagName('  MARKDOWN '), 'markdown')
  const duplicate = database.prepare('INSERT INTO tags (name, normalized_name, color) VALUES (?, ?, ?)')
  assert.throws(() => duplicate.run('markdown', 'markdown', '#346fa6'), /UNIQUE/)
  assert.equal((database.prepare('SELECT COUNT(*) count FROM tags').get() as { count: number }).count, 4)
  database.close()
})

test('reconciliation aborts inside the transaction if a tag association is invalid', () => {
  const database = databaseFixture()
  database.exec(`
    CREATE TABLE tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE project_tags (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE RESTRICT,
      PRIMARY KEY (project_id, tag_id)
    );
    CREATE TRIGGER reject_vue_association BEFORE INSERT ON project_tags
      WHEN NEW.tag_id = 1 BEGIN SELECT RAISE(ABORT, 'simulated migration failure'); END;
  `)
  const before = (database.prepare('SELECT COUNT(*) count FROM tags').get() as { count: number }).count
  assert.throws(() => database.transaction(() => reconcileLegacyProjectTags(database))(), /simulated migration failure/)
  assert.equal((database.prepare('SELECT COUNT(*) count FROM tags').get() as { count: number }).count, before)
  assert.equal((database.prepare('SELECT COUNT(*) count FROM project_tags').get() as { count: number }).count, 0)
  database.close()
})
