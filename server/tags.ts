import type Database from 'better-sqlite3'

export interface TagRow {
  id: number
  name: string
  normalized_name: string
  color: string
  description: string
  created_at: string
  updated_at: string
}

export interface TagRecord extends TagRow {
  project_count: number
}

export interface ProjectTag {
  id: number
  name: string
  normalized_name: string
  color: string
}

const defaultTagColors = ['#346fa6', '#0f8b75', '#cf6c25', '#7656c9', '#b45b72', '#527a35']

export function normalizeTagName(value: string) {
  return value.trim().normalize('NFKC').toLocaleLowerCase('en-US')
}

export function recommendedTagColor(normalized: string) {
  let hash = 0
  for (const char of normalized) hash = ((hash << 5) - hash + char.codePointAt(0)!) | 0
  return defaultTagColors[Math.abs(hash) % defaultTagColors.length]
}

export function validateTagInput(body: Record<string, unknown>) {
  const name = String(body.name ?? '').trim()
  const normalized = normalizeTagName(name)
  const color = String(body.color ?? (normalized ? recommendedTagColor(normalized) : '#346fa6')).toLowerCase()
  const description = String(body.description ?? '').trim()
  if (!name || name.length > 40) throw new Error('标签名称需为 1 至 40 个字符')
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('标签颜色格式不正确')
  if (description.length > 200) throw new Error('标签描述不能超过 200 个字符')
  return { name, normalized, color, description }
}

export function projectTags(database: Database.Database, projectId: number): ProjectTag[] {
  return database.prepare(`
    SELECT t.id, t.name, t.normalized_name, t.color
    FROM project_tags pt JOIN tags t ON t.id = pt.tag_id
    WHERE pt.project_id = ? ORDER BY t.name COLLATE NOCASE ASC, t.id ASC
  `).all(projectId) as ProjectTag[]
}

export function projectTagsForProjects(database: Database.Database, projectIds: number[]) {
  const tagsByProject = new Map<number, ProjectTag[]>()
  const ids = [...new Set(projectIds)].filter((id) => Number.isInteger(id) && id > 0)
  if (!ids.length) return tagsByProject
  const rows = database.prepare(`
    SELECT pt.project_id, t.id, t.name, t.normalized_name, t.color
    FROM project_tags pt JOIN tags t ON t.id = pt.tag_id
    WHERE pt.project_id IN (${ids.map(() => '?').join(',')})
    ORDER BY t.name COLLATE NOCASE ASC, t.id ASC
  `).all(...ids) as (ProjectTag & { project_id: number })[]
  for (const row of rows) {
    const tags = tagsByProject.get(row.project_id) ?? []
    tags.push({
      id: row.id,
      name: row.name,
      normalized_name: row.normalized_name,
      color: row.color,
    })
    tagsByProject.set(row.project_id, tags)
  }
  return tagsByProject
}

export function attachProjectTags(database: Database.Database, projectId: number, tagIds: number[]) {
  const knownProject = database.prepare('SELECT id FROM projects WHERE id = ?').get(projectId)
  if (!knownProject) throw new Error('项目不存在')
  const uniqueIds = [...new Set(tagIds)]
  const findTag = database.prepare('SELECT id FROM tags WHERE id = ?')
  for (const tagId of uniqueIds) {
    if (!findTag.get(tagId)) throw new Error('标签不存在')
  }
  database.prepare('DELETE FROM project_tags WHERE project_id = ?').run(projectId)
  const insert = database.prepare('INSERT INTO project_tags (project_id, tag_id) VALUES (?, ?)')
  for (const tagId of uniqueIds) insert.run(projectId, tagId)
}

export function insertTag(database: Database.Database, body: Record<string, unknown>) {
  const data = validateTagInput(body)
  const result = database.prepare(`
    INSERT INTO tags (name, normalized_name, color, description) VALUES (?, ?, ?, ?)
  `).run(data.name, data.normalized, data.color, data.description)
  return Number(result.lastInsertRowid)
}

export function updateTag(database: Database.Database, id: number, body: Record<string, unknown>) {
  const data = validateTagInput(body)
  const duplicate = database.prepare('SELECT id FROM tags WHERE normalized_name = ? AND id <> ?')
    .get(data.normalized, id)
  if (duplicate) throw new Error('标签名称已存在')
  const result = database.prepare(`
    UPDATE tags SET name = ?, normalized_name = ?, color = ?, description = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(data.name, data.normalized, data.color, data.description, id)
  if (!result.changes) throw new Error('标签不存在')
  return getTagRecord(database, id)!
}

export function findOrCreateTag(database: Database.Database, body: Record<string, unknown>) {
  const data = validateTagInput(body)
  const existing = database.prepare('SELECT id FROM tags WHERE normalized_name = ?').get(data.normalized) as
    { id: number } | undefined
  if (existing) return existing.id
  const result = database.prepare(`
    INSERT INTO tags (name, normalized_name, color, description) VALUES (?, ?, ?, ?)
  `).run(data.name, data.normalized, data.color, data.description)
  return Number(result.lastInsertRowid)
}

export function syncLegacyProjectTags(database: Database.Database, projectId: number) {
  const tags = projectTags(database, projectId)
  database.prepare('UPDATE projects SET tags = ? WHERE id = ?')
    .run(JSON.stringify(tags.map((tag) => tag.name)), projectId)
}

export function getTagRecord(database: Database.Database, id: number) {
  return database.prepare(`
    SELECT t.*, (SELECT COUNT(*) FROM project_tags pt JOIN projects p ON p.id = pt.project_id
      WHERE pt.tag_id = t.id AND p.archived = 0) project_count
    FROM tags t WHERE t.id = ?
  `).get(id) as TagRecord | undefined
}
