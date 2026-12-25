import express from 'express'
import cookieParser from 'cookie-parser'
import bcrypt from 'bcryptjs'
import fs from 'node:fs'
import path from 'node:path'
import { db } from './db'
import { createSession, requireAuth } from './auth'
import { COOKIE_NAME } from './config'
import { fetchProjectHealth, type OutboundUrlError, validateHttpUrl } from './outbound-url'
import { releaseMetadata } from './release'
import {
  attachProjectTags, getTagRecord, insertTag, projectTagsForProjects, syncLegacyProjectTags,
  projectTags, type ProjectTag,
  type TagRecord, updateTag,
} from './tags'

type ProjectRow = Record<string, unknown>
const app = express()
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "frame-src 'self' http: https:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
  ].join('; '))
  next()
})
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  next()
})
app.use(express.json({ limit: '256kb' }))
app.use(cookieParser())

let healthProbeErrorReported = false
app.get('/api/health', (_req, res) => {
  try {
    const database = db.prepare('SELECT COUNT(*) AS project_count FROM projects').get() as { project_count: number }
    return res.json({
      status: 'ok',
      service: 'personal-project-hub',
      ...releaseMetadata(),
      database: {
        connected: true,
        project_count: database.project_count,
      },
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    if (!healthProbeErrorReported) {
      healthProbeErrorReported = true
      console.error('Health check database probe failed', error instanceof Error ? error.name : 'UnknownError')
    }
    return res.status(503).json({
      status: 'unavailable',
      service: 'personal-project-hub',
      ...releaseMetadata(),
      database: { connected: false },
      timestamp: new Date().toISOString(),
    })
  }
})

const projectSelect = `
  SELECT p.*, c.name AS category_name, c.color AS category_color,
    (SELECT COUNT(*) FROM project_resources r WHERE r.project_id = p.id) AS resource_count
  FROM projects p LEFT JOIN categories c ON c.id = p.category_id
`

function withParsedLists<T extends Record<string, unknown>>(
  row: T,
  tagsByProject?: Map<number, ProjectTag[]>,
) {
  const tags = tagsByProject?.get(Number(row.id)) ?? []
  return {
    ...row,
    tech_stack: parseList(row.tech_stack),
    tags: tags.map((tag) => tag.name),
    tag_details: tags,
    favorite: Boolean(row.favorite),
    featured: Boolean(row.featured),
    archived: Boolean(row.archived),
  }
}

function mapProjects(rows: unknown[]) {
  const tagsByProject = projectTagsForProjects(db, rows.map((row) => Number((row as ProjectRow).id)))
  return rows.map((row) => withParsedLists(row as Record<string, unknown>, tagsByProject))
}

function parseList(value: unknown): string[] {
  try {
    const parsed = JSON.parse(String(value ?? '[]'))
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

function projectPayload(body: Record<string, unknown>) {
  const name = String(body.name ?? '').trim()
  const projectCode = String(body.project_code ?? '').trim().toUpperCase()
  if (!name) throw new Error('请输入项目名称')
  if (!/^(?=.*[A-Z0-9])[A-Z0-9-]{2,64}$/.test(projectCode)) throw new Error('项目标识至少包含一个字母或数字，且只能使用字母、数字和连字符')
  const sourceType = ['LOCAL', 'SERVER', 'EXTERNAL'].includes(String(body.source_type)) ? String(body.source_type) : 'LOCAL'
  const status = ['RUNNING', 'STOPPED', 'UNREACHABLE', 'UNKNOWN', 'MAINTENANCE', 'ARCHIVED'].includes(String(body.status))
    ? String(body.status) : 'UNKNOWN'
  const projectType = String(body.project_type ?? 'WEB')
  if (!['WEB', 'DESKTOP', 'MOBILE', 'SERVICE'].includes(projectType)) {
    throw new Error('项目类型不正确')
  }
  const environment = String(body.environment ?? 'DEV')
  if (!['DEV', 'STAGING', 'PROD'].includes(environment)) {
    throw new Error('部署环境不正确')
  }
  const techStack = Array.isArray(body.tech_stack) ? body.tech_stack.map(String) : []
  if (techStack.length > 30 || techStack.some((item) => item.length > 40)) {
    throw new Error('技术栈最多 30 项，单项不超过 40 个字符')
  }
  const tagIds = Array.isArray(body.tag_ids)
    ? [...new Set(body.tag_ids.map(Number))]
    : null
  if (Array.isArray(body.tag_ids) && body.tag_ids.length > 30) {
    throw new Error('标签关联需为最多 30 个有效标签 ID')
  }
  if (tagIds) {
    if (tagIds.length > 30 || tagIds.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new Error('标签关联需为最多 30 个有效标签 ID')
    }
    const existing = db.prepare(
      `SELECT id FROM tags WHERE id IN (${tagIds.map(() => '?').join(',') || 'NULL'})`,
    ).all(...tagIds) as { id: number }[]
    if (existing.length !== tagIds.length) {
      const error = new Error('标签不存在') as Error & { status: number }
      error.status = 404
      throw error
    }
  }
  const categoryId = body.category_id ? Number(body.category_id) : null
  if (categoryId !== null && !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
    throw new Error('项目分类不存在')
  }
  return {
    project_code: projectCode,
    name,
    description: String(body.description ?? '').trim(),
    category_id: categoryId,
    project_type: projectType,
    source_type: sourceType,
    tech_stack: JSON.stringify(techStack),
    git_url: validateHttpUrl(body.git_url),
    default_url: validateHttpUrl(body.default_url),
    local_path: String(body.local_path ?? '').trim(),
    start_command: String(body.start_command ?? '').trim(),
    environment,
    status,
    featured: body.featured === false ? 0 : 1,
    embed_mode: ['AUTO', 'NEW_WINDOW'].includes(String(body.embed_mode)) ? String(body.embed_mode) : 'AUTO',
    tag_ids: tagIds,
  }
}

function tagIdsPayload(value: unknown) {
  if (!Array.isArray(value)) throw new Error('tag_ids 必须为标签 ID 数组')
  if (value.length > 30) throw new Error('标签关联需为最多 30 个有效标签 ID')
  const tagIds = [...new Set(value.map(Number))]
  if (tagIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new Error('标签关联需为最多 30 个有效标签 ID')
  }
  const existing = db.prepare(
    `SELECT id FROM tags WHERE id IN (${tagIds.map(() => '?').join(',') || 'NULL'})`,
  ).all(...tagIds) as { id: number }[]
  if (existing.length !== tagIds.length) {
    const error = new Error('标签不存在') as Error & { status: number }
    error.status = 404
    throw error
  }
  return tagIds
}

function attachTagsForProject(projectId: number, tagIds: number[]) {
  const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(projectId) as
    { id: number; name: string } | undefined
  if (!project) {
    const error = new Error('项目不存在') as Error & { status: number }
    error.status = 404
    throw error
  }
  db.transaction(() => {
    attachProjectTags(db, projectId, tagIds)
    syncLegacyProjectTags(db, projectId)
    db.prepare('UPDATE projects SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(projectId)
    db.prepare('INSERT INTO activity_logs (project_id, action, detail) VALUES (?, ?, ?)')
      .run(projectId, 'TAGS_UPDATED', `更新项目「${project.name}」的标签`)
  })()
}

function getProject(id: number) {
  const project = db.prepare(`${projectSelect} WHERE p.id = ?`).get(id) as ProjectRow | undefined
  if (!project) return null
  return withParsedLists(project, projectTagsForProjects(db, [id]))
}

app.get('/api/auth/me', (req, res) => {
  if (!req.cookies[COOKIE_NAME]) return res.status(204).end()
  return requireAuth(req, res, () => {
    const preferences = db.prepare('SELECT preferences FROM users WHERE id = ?').get(req.user!.id) as
      { preferences: string } | undefined
    let parsed: Record<string, unknown> = {}
    try {
      parsed = JSON.parse(preferences?.preferences ?? '{}')
    } catch {
      parsed = {}
    }
    res.json({ ...req.user, preferences: parsed })
  })
})

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email ?? '').trim().toLowerCase()
  const password = String(req.body.password ?? '')
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email) as
    (Record<string, unknown> & { id: number; password_hash: string }) | undefined
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ message: '邮箱或密码不正确' })
  }
  res.cookie(COOKIE_NAME, createSession(user.id), {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.HUB_COOKIE_SECURE === 'true',
    maxAge: 7 * 86_400_000,
  })
  let preferences: Record<string, unknown> = {}
  try {
    preferences = JSON.parse(String(user.preferences ?? '{}'))
  } catch {
    preferences = {}
  }
  return res.json({ id: user.id, name: user.name, email: user.email, preferences })
})

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.HUB_COOKIE_SECURE === 'true',
  })
  res.status(204).end()
})

app.use('/api', requireAuth)

app.patch('/api/profile', (req, res) => {
  const name = String(req.body.name ?? '').trim()
  if (!name || name.length > 40) return res.status(400).json({ message: '显示名称需为 1 至 40 个字符' })
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user!.id)
  return res.json({ ...req.user, name })
})

app.patch('/api/profile/password', (req, res) => {
  const currentPassword = String(req.body.current_password ?? '')
  const newPassword = String(req.body.new_password ?? '')
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ message: '新密码需为 8 至 128 个字符' })
  }
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as
    { password_hash: string } | undefined
  if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
    return res.status(400).json({ message: '当前密码不正确' })
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .run(bcrypt.hashSync(newPassword, 10), req.user!.id)
  return res.json({ message: '密码已更新' })
})

app.patch('/api/preferences', (req, res) => {
  const compact = req.body.compact === true
  const preferences = JSON.stringify({
    compact,
    projectView: ['grid', 'list', 'compact'].includes(String(req.body.project_view))
      ? String(req.body.project_view) : 'grid',
    sorting: ['updated', 'name', 'status'].includes(String(req.body.sorting))
      ? String(req.body.sorting) : 'updated',
  })
  db.prepare('UPDATE users SET preferences = ? WHERE id = ?').run(preferences, req.user!.id)
  return res.json(JSON.parse(preferences))
})

app.get('/api/dashboard', (_req, res) => {
  const projectCounts = db.prepare(`
    SELECT COUNT(*) total,
      SUM(status = 'RUNNING') running,
      SUM(source_type = 'LOCAL') local,
      SUM(source_type = 'SERVER') server,
      SUM(status = 'UNREACHABLE') abnormal,
      SUM(favorite = 1) favorites
    FROM projects WHERE archived = 0
  `).get()
  const featured = db.prepare(`${projectSelect} WHERE p.archived = 0 AND p.featured = 1 ORDER BY p.sort_order ASC, p.updated_at DESC LIMIT 5`).all()
  const recent = db.prepare(`
    ${projectSelect} WHERE p.archived = 0 AND p.last_opened_at IS NOT NULL ORDER BY p.last_opened_at DESC LIMIT 4
  `).all()
  const activity = db.prepare(`
    SELECT a.*, p.name project_name FROM activity_logs a LEFT JOIN projects p ON p.id = a.project_id ORDER BY a.created_at DESC LIMIT 7
  `).all()
  const categories = db.prepare(`
    SELECT c.id, c.name, c.color, c.icon, COUNT(p.id) project_count FROM categories c
    LEFT JOIN projects p ON p.category_id = c.id AND p.archived = 0 GROUP BY c.id ORDER BY project_count DESC
  `).all()
  res.json({
    stats: projectCounts,
    featured: mapProjects(featured),
    recent: mapProjects(recent),
    activity,
    categories,
  })
})

app.get('/api/projects', (req, res) => {
  const conditions = ['p.archived = ?']
  const values: unknown[] = [req.query.archive === 'true' ? 1 : 0]
  if (req.query.favorite === 'true') conditions.push('p.favorite = 1')
  if (req.query.recent === 'true') conditions.push('p.last_opened_at IS NOT NULL')
  const allowedStatuses = ['RUNNING', 'STOPPED', 'UNREACHABLE', 'UNKNOWN', 'MAINTENANCE', 'ARCHIVED']
  if (req.query.status && allowedStatuses.includes(String(req.query.status))) {
    conditions.push('p.status = ?')
    values.push(req.query.status)
  }
  if (req.query.source && ['LOCAL', 'SERVER', 'EXTERNAL'].includes(String(req.query.source))) {
    conditions.push('p.source_type = ?')
    values.push(req.query.source)
  }
  if (req.query.category && Number.isInteger(Number(req.query.category)) && Number(req.query.category) > 0) {
    conditions.push('p.category_id = ?')
    values.push(Number(req.query.category))
  }
  const rawTags = (Array.isArray(req.query.tags) ? req.query.tags : [req.query.tags ?? ''])
    .flatMap((value) => String(value).split(','))
    .map((value) => value.trim())
    .filter(Boolean)
  if (rawTags.length > 30) return res.status(400).json({ message: '标签筛选最多支持 30 项' })
  const tagIds = [...new Set(rawTags.map(Number))]
  if (tagIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    return res.status(400).json({ message: '标签筛选参数包含无效标签 ID' })
  }
  if (tagIds.length > 30) return res.status(400).json({ message: '标签筛选最多支持 30 项' })
  if (tagIds.length) {
    conditions.push(`p.id IN (
      SELECT pt.project_id FROM project_tags pt WHERE pt.tag_id IN (${tagIds.map(() => '?').join(',')})
      GROUP BY pt.project_id HAVING COUNT(DISTINCT pt.tag_id) = ?
    )`)
    values.push(...tagIds, tagIds.length)
  }
  const search = String(req.query.search ?? '').trim()
  if (search) {
    conditions.push('(p.name LIKE ? OR p.description LIKE ? OR p.tags LIKE ? OR p.tech_stack LIKE ?)')
    values.push(...Array(4).fill(`%${search}%`))
  }
  const order = req.query.recent === 'true' ? 'p.last_opened_at DESC' : 'p.updated_at DESC, p.id DESC'
  const projects = db.prepare(`${projectSelect} WHERE ${conditions.join(' AND ')} ORDER BY ${order}`).all(...values)
  res.json(mapProjects(projects))
})

app.get('/api/projects/:id', (req, res) => {
  const project = getProject(Number(req.params.id))
  if (!project) return res.status(404).json({ message: '项目不存在' })
  const resources = db.prepare('SELECT * FROM project_resources WHERE project_id = ? ORDER BY created_at DESC').all(req.params.id)
  const checks = db.prepare('SELECT * FROM health_checks WHERE project_id = ? ORDER BY checked_at DESC LIMIT 24').all(req.params.id)
  return res.json({ ...project, resources, checks })
})

app.get('/api/projects/:id/tags', (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: '项目 ID 不正确' })
  if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(id)) {
    return res.status(404).json({ message: '项目不存在' })
  }
  return res.json(projectTags(db, id))
})

app.put('/api/projects/:id/tags', (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: '项目 ID 不正确' })
  try {
    const tagIds = tagIdsPayload(req.body?.tag_ids)
    attachTagsForProject(id, tagIds)
    return res.json(projectTags(db, id))
  } catch (error) {
    const status = (error as Error & { status?: number }).status ?? 400
    return res.status(status).json({
      message: error instanceof Error ? error.message : '项目标签更新失败',
    })
  }
})

app.post('/api/projects', (req, res) => {
  try {
    const data = projectPayload(req.body)
    const { tag_ids: tagIds, ...projectData } = data
    const id = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO projects (project_code, name, description, category_id, project_type, source_type, tech_stack, tags,
          git_url, default_url, local_path, start_command, environment, status, featured, embed_mode)
        VALUES (@project_code, @name, @description, @category_id, @project_type, @source_type, @tech_stack, '[]',
          @git_url, @default_url, @local_path, @start_command, @environment, @status, @featured, @embed_mode)
      `).run(projectData)
      const projectId = Number(result.lastInsertRowid)
      db.prepare('INSERT INTO activity_logs (project_id, action, detail) VALUES (?, ?, ?)')
        .run(projectId, 'CREATED', `新增项目「${data.name}」`)
      if (tagIds) attachTagsForProject(projectId, tagIds)
      return projectId
    })()
    return res.status(201).json(getProject(id))
  } catch (error) {
    const message = error instanceof Error ? error.message : '保存失败'
    const typedStatus = (error as Error & { status?: number }).status
    const status = typedStatus ?? (message.includes('UNIQUE') ? 409 : 400)
    return res.status(status).json({ message: message.includes('UNIQUE') ? '项目标识已存在' : message })
  }
})

app.put('/api/projects/:id', (req, res) => {
  try {
    const data = projectPayload(req.body)
    const { tag_ids: tagIds, ...projectData } = data
    const updated = db.transaction(() => {
      const result = db.prepare(`
        UPDATE projects SET project_code=@project_code, name=@name, description=@description,
          category_id=@category_id, project_type=@project_type, source_type=@source_type,
          tech_stack=@tech_stack, git_url=@git_url, default_url=@default_url,
          local_path=@local_path, start_command=@start_command, environment=@environment,
          status=@status, featured=@featured, embed_mode=@embed_mode, updated_at=CURRENT_TIMESTAMP
        WHERE id=@id
      `).run({ ...projectData, id: Number(req.params.id) })
      if (!result.changes) return false
      if (tagIds) attachTagsForProject(Number(req.params.id), tagIds)
      else syncLegacyProjectTags(db, Number(req.params.id))
      db.prepare('INSERT INTO activity_logs (project_id, action, detail) VALUES (?, ?, ?)')
        .run(req.params.id, 'UPDATED', `更新项目「${data.name}」`)
      return true
    })()
    if (!updated) return res.status(404).json({ message: '项目不存在' })
    return res.json(getProject(Number(req.params.id)))
  } catch (error) {
    const message = error instanceof Error ? error.message : '保存失败'
    const typedStatus = (error as Error & { status?: number }).status
    return res.status(typedStatus ?? (message.includes('UNIQUE') ? 409 : 400))
      .json({ message: message.includes('UNIQUE') ? '项目标识已存在' : message })
  }
})

app.patch('/api/projects/:id/favorite', (req, res) => {
  const result = db.prepare('UPDATE projects SET favorite = 1 - favorite, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(req.params.id)
  if (!result.changes) return res.status(404).json({ message: '项目不存在' })
  return res.json(getProject(Number(req.params.id)))
})

app.patch('/api/projects/:id/archive', (req, res) => {
  const result = db.prepare('UPDATE projects SET archived = 1 - archived, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(req.params.id)
  if (!result.changes) return res.status(404).json({ message: '项目不存在' })
  return res.json(getProject(Number(req.params.id)))
})

app.delete('/api/projects/:id', (req, res) => {
  const project = getProject(Number(req.params.id))
  if (!project) return res.status(404).json({ message: '项目不存在' })
  try {
    db.transaction(() => {
      db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id)
      db.prepare('INSERT INTO activity_logs (action, detail) VALUES (?, ?)').run('DELETED', `删除项目「${project.name}」`)
    })()
    return res.status(204).end()
  } catch (error) {
    console.error('Project deletion failed', error instanceof Error ? error.name : 'UnknownError')
    return res.status(500).json({ message: '项目删除失败，请稍后重试' })
  }
})

app.post('/api/projects/:id/open', (req, res) => {
  const project = getProject(Number(req.params.id))
  if (!project) return res.status(404).json({ message: '项目不存在' })
  db.prepare('UPDATE projects SET last_opened_at = ? WHERE id = ?').run(new Date().toISOString(), req.params.id)
  db.prepare('INSERT INTO access_logs (project_id) VALUES (?)').run(req.params.id)
  return res.status(204).end()
})

app.post('/api/projects/:id/check', async (req, res) => {
  try {
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id) as
      { id: number; default_url: string; status: string } | undefined
    if (!project) return res.status(404).json({ message: '项目不存在' })
    if (!project.default_url) {
      db.prepare("UPDATE projects SET status = 'UNKNOWN', checked_at = ? WHERE id = ?").run(new Date().toISOString(), project.id)
      return res.json({ status: 'UNKNOWN', response_time: null })
    }
    const started = performance.now()
    let status = 'UNREACHABLE'
    let httpStatus: number | null = null
    let detail = '健康检查未通过，服务无法访问'
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)
    try {
      const response = await fetchProjectHealth(project.default_url, { method: 'GET', signal: controller.signal })
      httpStatus = response.status
      // Redirects are deliberately not followed by the security boundary.
      status = response.status < 500 && response.status < 400 ? 'RUNNING' : 'UNREACHABLE'
      if (status === 'RUNNING') {
        detail = `服务响应正常 · ${Math.round(performance.now() - started)} ms`
      } else {
        detail = `健康检查返回 HTTP ${response.status}`
      }
      await response.body?.cancel()
    } catch (error) {
      status = 'UNREACHABLE'
      const code = (error as Partial<OutboundUrlError>).code
      if (code === 'UNSAFE_URL') {
        detail = '检测地址不符合安全规则'
      } else if (code === 'INVALID_URL') {
        detail = '检测地址格式不正确'
      } else {
        console.error('Project health check failed', error instanceof Error ? error.name : 'UnknownError')
      }
    } finally {
      clearTimeout(timeout)
    }
    const responseTime = Math.round(performance.now() - started)
    const checkedAt = new Date().toISOString()
    db.transaction(() => {
      db.prepare('UPDATE projects SET status = ?, response_time = ?, checked_at = ? WHERE id = ?')
        .run(status, responseTime, checkedAt, project.id)
      db.prepare('INSERT INTO health_checks (project_id, status, response_time, http_status, checked_at) VALUES (?, ?, ?, ?, ?)')
        .run(project.id, status, responseTime, httpStatus, checkedAt)
      db.prepare('INSERT INTO activity_logs (project_id, action, detail) VALUES (?, ?, ?)')
        .run(project.id, 'STATUS_CHECK', detail)
    })()
    return res.json({ status, response_time: responseTime, http_status: httpStatus, detail, checked_at: checkedAt })
  } catch (error) {
    console.error('Project health check route failed', error instanceof Error ? error.name : 'UnknownError')
    return res.status(500).json({ message: '项目状态检测失败，请稍后重试' })
  }
})

app.get('/api/categories', (_req, res) => {
  res.json(db.prepare(`
    SELECT c.*, COUNT(p.id) project_count FROM categories c
    LEFT JOIN projects p ON p.category_id = c.id AND p.archived = 0
    GROUP BY c.id ORDER BY c.created_at ASC
  `).all())
})

app.post('/api/categories', (req, res) => {
  const name = String(req.body.name ?? '').trim()
  const color = String(req.body.color ?? '#3e63dd')
  const icon = String(req.body.icon ?? 'folder')
  if (!name || name.length > 40) return res.status(400).json({ message: '分类名称需为 1 至 40 个字符' })
  if (!/^#[0-9a-f]{6}$/i.test(color)) return res.status(400).json({ message: '分类颜色格式不正确' })
  if (!/^[a-z0-9-]{1,32}$/i.test(icon)) return res.status(400).json({ message: '分类图标格式不正确' })
  try {
    const result = db.prepare('INSERT INTO categories (name, color, icon) VALUES (?, ?, ?)').run(name, color, icon)
    return res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid))
  } catch {
    return res.status(409).json({ message: '分类名称已存在' })
  }
})

app.put('/api/categories/:id', (req, res) => {
  const name = String(req.body.name ?? '').trim()
  const color = String(req.body.color ?? '#3e63dd')
  const icon = String(req.body.icon ?? 'folder')
  if (!name || name.length > 40) return res.status(400).json({ message: '分类名称需为 1 至 40 个字符' })
  if (!/^#[0-9a-f]{6}$/i.test(color)) return res.status(400).json({ message: '分类颜色格式不正确' })
  if (!/^[a-z0-9-]{1,32}$/i.test(icon)) return res.status(400).json({ message: '分类图标格式不正确' })
  try {
    const result = db.prepare('UPDATE categories SET name = ?, color = ?, icon = ? WHERE id = ?')
      .run(name, color, icon, req.params.id)
    if (!result.changes) return res.status(404).json({ message: '分类不存在' })
    return res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id))
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE')) {
      return res.status(409).json({ message: '分类名称已存在' })
    }
    throw error
  }
})

app.delete('/api/categories/:id', (req, res) => {
  try {
    const result = db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id)
    if (!result.changes) return res.status(404).json({ message: '分类不存在' })
    return res.status(204).end()
  } catch (error) {
    console.error('Category deletion failed', error instanceof Error ? error.name : 'UnknownError')
    return res.status(500).json({ message: '分类删除失败，请稍后重试' })
  }
})

function tagQuery(where = '', values: unknown[] = []) {
  return db.prepare(`
    SELECT t.*, (
      SELECT COUNT(*) FROM project_tags pt
      JOIN projects p ON p.id = pt.project_id
      WHERE pt.tag_id = t.id AND p.archived = 0
    ) AS project_count
    FROM tags t ${where} ORDER BY t.name COLLATE NOCASE ASC, t.id ASC
  `).all(...values) as TagRecord[]
}

app.get('/api/tags', (req, res) => {
  const q = String(req.query.q ?? '').trim()
  if (q.length > 80) return res.status(400).json({ message: '标签搜索词不能超过 80 个字符' })
  if (!q) return res.json(tagQuery())
  return res.json(tagQuery(
    'WHERE t.name LIKE ? OR t.description LIKE ?',
    [`%${q}%`, `%${q}%`],
  ))
})

app.get('/api/tags/:id', (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: '标签 ID 不正确' })
  const tag = getTagRecord(db, id)
  if (!tag) return res.status(404).json({ message: '标签不存在' })
  return res.json(tag)
})

app.get('/api/tags/:id/projects', (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: '标签 ID 不正确' })
  if (!getTagRecord(db, id)) return res.status(404).json({ message: '标签不存在' })
  const projects = db.prepare(`
    ${projectSelect}
    JOIN project_tags selected_tag ON selected_tag.project_id = p.id
    WHERE selected_tag.tag_id = ? AND p.archived = 0
    ORDER BY p.updated_at DESC, p.id DESC
  `).all(id)
  return res.json(mapProjects(projects))
})

app.post('/api/tags', (req, res) => {
  try {
    const id = insertTag(db, req.body)
    return res.status(201).json(getTagRecord(db, id))
  } catch (error) {
    const message = error instanceof Error ? error.message : '标签创建失败'
    return res.status(/UNIQUE|已存在/.test(message) ? 409 : 400).json({
      message: /UNIQUE|已存在/.test(message) ? '标签名称已存在' : message,
    })
  }
})

app.put('/api/tags/:id', (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: '标签 ID 不正确' })
  try {
    const tag = db.transaction(() => {
      const updated = updateTag(db, id, req.body)
      const projects = db.prepare('SELECT project_id FROM project_tags WHERE tag_id = ?').all(id) as
        { project_id: number }[]
      for (const project of projects) syncLegacyProjectTags(db, project.project_id)
      return updated
    })()
    return res.json(tag)
  } catch (error) {
    const message = error instanceof Error ? error.message : '标签更新失败'
    if (message === '标签名称已存在') return res.status(409).json({ message })
    return res.status(message === '标签不存在' ? 404 : 400).json({ message })
  }
})

app.delete('/api/tags/:id', (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: '标签 ID 不正确' })
  try {
    const result = db.transaction(() => {
      const tag = db.prepare('SELECT id, name FROM tags WHERE id = ?').get(id) as { id: number; name: string } | undefined
      if (!tag) return 'missing' as const
      const count = (db.prepare('SELECT COUNT(*) count FROM project_tags WHERE tag_id = ?').get(id) as { count: number }).count
      if (count) return 'used' as const
      db.prepare('DELETE FROM tags WHERE id = ?').run(id)
      db.prepare('INSERT INTO activity_logs (action, detail) VALUES (?, ?)').run('TAG_DELETED', `删除标签「${tag.name}」`)
      return 'deleted' as const
    }).immediate()
    if (result === 'missing') return res.status(404).json({ message: '标签不存在' })
    if (result === 'used') return res.status(409).json({ message: '标签仍被项目使用，请先在项目中解除关联' })
    return res.status(204).end()
  } catch (error) {
    console.error('Tag deletion failed', error instanceof Error ? error.name : 'UnknownError')
    return res.status(500).json({ message: '标签删除失败，请稍后重试' })
  }
})

app.get('/api/resources', (_req, res) => {
  res.json(db.prepare(`
    SELECT r.*, p.name project_name FROM project_resources r JOIN projects p ON p.id = r.project_id
    WHERE p.archived = 0 ORDER BY r.created_at DESC
  `).all())
})

app.post('/api/projects/:id/resources', (req, res) => {
  try {
    const title = String(req.body.title ?? '').trim()
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id)
    if (!project) return res.status(404).json({ message: '项目不存在' })
    if (!title || title.length > 120) return res.status(400).json({ message: '资料名称需为 1 至 120 个字符' })
    const type = String(req.body.type ?? 'DOC')
    if (!['DOC', 'DESIGN', 'LINK'].includes(type)) return res.status(400).json({ message: '资料类型不正确' })
    const result = db.prepare('INSERT INTO project_resources (project_id, title, type, url) VALUES (?, ?, ?, ?)')
      .run(req.params.id, title, type, validateHttpUrl(req.body.url))
    return res.status(201).json(db.prepare('SELECT * FROM project_resources WHERE id = ?').get(result.lastInsertRowid))
  } catch (error) {
    return res.status(400).json({ message: error instanceof Error ? error.message : '资料保存失败' })
  }
})

app.put('/api/resources/:id', (req, res) => {
  try {
    const existing = db.prepare('SELECT id FROM project_resources WHERE id = ?').get(req.params.id)
    if (!existing) return res.status(404).json({ message: '资料不存在' })
    const title = String(req.body.title ?? '').trim()
    if (!title || title.length > 120) return res.status(400).json({ message: '资料名称需为 1 至 120 个字符' })
    const type = String(req.body.type ?? 'DOC')
    if (!['DOC', 'DESIGN', 'LINK'].includes(type)) return res.status(400).json({ message: '资料类型不正确' })
    db.prepare('UPDATE project_resources SET title = ?, type = ?, url = ? WHERE id = ?')
      .run(title, type, validateHttpUrl(req.body.url), req.params.id)
    return res.json(db.prepare('SELECT * FROM project_resources WHERE id = ?').get(req.params.id))
  } catch (error) {
    return res.status(400).json({ message: error instanceof Error ? error.message : '资料保存失败' })
  }
})

app.delete('/api/resources/:id', (req, res) => {
  const result = db.prepare('DELETE FROM project_resources WHERE id = ?').run(req.params.id)
  if (!result.changes) return res.status(404).json({ message: '资料不存在' })
  return res.status(204).end()
})

app.get('/api/monitoring', (_req, res) => {
  const projects = db.prepare(`${projectSelect} WHERE p.archived = 0 ORDER BY CASE p.status
    WHEN 'UNREACHABLE' THEN 1 WHEN 'STOPPED' THEN 2 WHEN 'RUNNING' THEN 3 ELSE 4 END, p.name`).all()
  const history = db.prepare(`
    SELECT h.*, p.name project_name FROM health_checks h JOIN projects p ON p.id = h.project_id
    ORDER BY h.checked_at DESC LIMIT 40
  `).all()
  const summary = db.prepare(`
    SELECT COUNT(*) total, SUM(status = 'RUNNING') running, SUM(status = 'UNREACHABLE') abnormal,
      AVG(CASE WHEN status = 'RUNNING' THEN response_time END) avg_response
    FROM projects WHERE archived = 0
  `).get()
  res.json({ projects: mapProjects(projects), history, summary })
})

app.get('/api/activity', (_req, res) => {
  res.json(db.prepare(`
    SELECT a.*, p.name project_name FROM activity_logs a LEFT JOIN projects p ON p.id = a.project_id ORDER BY a.created_at DESC LIMIT 100
  `).all())
})

app.use('/api', (_req, res) => {
  res.status(404).json({ message: '接口不存在' })
})

const distDirectory = path.resolve('dist')
const indexFile = path.join(distDirectory, 'index.html')
if (process.env.NODE_ENV === 'production' && fs.existsSync(indexFile)) {
  app.use(express.static(distDirectory, { index: false }))
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) return res.sendFile(indexFile)
    next()
  })
}

app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof SyntaxError && 'status' in error && error.status === 400) {
    return res.status(400).json({ message: '请求内容不是有效的 JSON' })
  }
  console.error(error)
  return res.status(500).json({ message: '服务器内部错误' })
})

export default app
