import fs from 'node:fs'
import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import { DATA_DIR, DB_PATH, DEMO_ACCOUNT } from './config'
import { migrateLegacyTags, reconcileLegacyProjectTags } from './tag-migration'

fs.mkdirSync(DATA_DIR, { recursive: true })

export const db = new Database(DB_PATH)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    preferences TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'folder',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    project_type TEXT NOT NULL DEFAULT 'WEB',
    source_type TEXT NOT NULL DEFAULT 'LOCAL',
    tech_stack TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    git_url TEXT NOT NULL DEFAULT '',
    default_url TEXT NOT NULL DEFAULT '',
    local_path TEXT NOT NULL DEFAULT '',
    start_command TEXT NOT NULL DEFAULT '',
    environment TEXT NOT NULL DEFAULT 'DEV',
    status TEXT NOT NULL DEFAULT 'UNKNOWN',
    response_time INTEGER,
    favorite INTEGER NOT NULL DEFAULT 0,
    featured INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    embed_mode TEXT NOT NULL DEFAULT 'AUTO',
    last_opened_at TEXT,
    checked_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS project_resources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS access_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    accessed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS health_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    response_time INTEGER,
    http_status INTEGER,
    checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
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
  CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_projects_favorite_updated ON projects(favorite, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_projects_category_updated ON projects(category_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_projects_recent ON projects(last_opened_at DESC)
    WHERE last_opened_at IS NOT NULL AND archived = 0;
  CREATE INDEX IF NOT EXISTS idx_access_logs_time ON access_logs(accessed_at DESC);
  CREATE INDEX IF NOT EXISTS idx_health_checks_project ON health_checks(project_id, checked_at DESC);
  CREATE INDEX IF NOT EXISTS idx_project_tags_tag ON project_tags(tag_id, project_id);
  CREATE INDEX IF NOT EXISTS idx_tags_updated ON tags(updated_at DESC);
`)

const projectColumns = db.prepare('PRAGMA table_info(projects)').all() as { name: string }[]
if (!projectColumns.some((column) => column.name === 'sort_order')) {
  db.exec('ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0')
}

const userColumns = db.prepare('PRAGMA table_info(users)').all() as { name: string }[]
if (!userColumns.some((column) => column.name === 'preferences')) {
  db.exec("ALTER TABLE users ADD COLUMN preferences TEXT NOT NULL DEFAULT '{}'")
}

const categorySeed = [
  ['全栈应用', '#3e63dd', 'layers'],
  ['AI 工具', '#7c5ce5', 'sparkles'],
  ['开发工具', '#0f8b75', 'terminal'],
  ['数据平台', '#cf6c25', 'database'],
]

const seed = db.transaction(() => {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
  if (!userCount.count) {
    db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
      .run(DEMO_ACCOUNT.name, DEMO_ACCOUNT.email, bcrypt.hashSync(DEMO_ACCOUNT.password, 10))
  }

  for (const [name, color, icon] of categorySeed) {
    db.prepare('INSERT OR IGNORE INTO categories (name, color, icon) VALUES (?, ?, ?)').run(name, color, icon)
  }
})

seed()
const tablesBeforeTagMigration = db.prepare(
  "SELECT COUNT(*) count FROM sqlite_master WHERE type = 'table' AND name IN ('tags', 'project_tags')",
).get() as { count: number }
if (tablesBeforeTagMigration.count < 2) {
  db.transaction(() => {
    migrateLegacyTags(db)
    reconcileLegacyProjectTags(db)
  }).immediate()
}
