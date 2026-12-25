import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'project-hub-test-'))
process.env.HUB_DATA_DIR = dataDirectory
process.env.HUB_JWT_SECRET = 'isolated-project-hub-test-secret'

const { default: app } = await import('./app')
const { db } = await import('./db')
const { BUILD_ID, APP_VERSION } = await import('./release')

let server: ReturnType<typeof app.listen>
let baseUrl = ''
let sessionCookie = ''

async function request(pathname: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  if (sessionCookie) headers.set('Cookie', sessionCookie)
  return fetch(`${baseUrl}${pathname}`, { ...init, headers })
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address()
      assert(address && typeof address !== 'string')
      baseUrl = `http://127.0.0.1:${address.port}`
      resolve()
    })
  })
})

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
  db.close()
  fs.rmSync(dataDirectory, { recursive: true, force: true })
})

test('public health reports release identity and database connectivity without secrets', async () => {
  const response = await request('/api/health')
  assert.equal(response.status, 200)
  const body = await response.text()
  assert.equal(body.includes(process.env.HUB_JWT_SECRET!), false)
  assert.equal(body.includes(dataDirectory), false)
  assert.equal(body.includes('development-only-project-hub-secret'), false)
  const health = JSON.parse(body) as {
    status: string
    service: string
    version: string
    build_id: string
    database: { connected: boolean; project_count: number }
  }
  assert.equal(health.status, 'ok')
  assert.equal(health.service, 'personal-project-hub')
  assert.equal(health.version, APP_VERSION)
  assert.equal(health.build_id, BUILD_ID)
  assert.equal(health.database.connected, true)
  assert.equal(health.database.project_count, 0)
})

test('protected APIs reject anonymous requests', async () => {
  const response = await request('/api/dashboard')
  assert.equal(response.status, 401)
  assert.equal((await response.json()).message, '请先登录')

  const sessionResponse = await request('/api/auth/me')
  assert.equal(sessionResponse.status, 204)
})

test('login sets an HttpOnly session cookie', async () => {
  const response = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@projecthub.local', password: 'hub123456' }),
  })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('set-cookie') ?? '', /hub_session=.*HttpOnly/i)
  sessionCookie = (response.headers.get('set-cookie') ?? '').split(';')[0]
  const user = await response.json()
  assert.equal(user.name, '林航')
})

test('project CRUD uses the isolated database', async () => {
  const uniqueCode = `TEST-${Date.now()}`
  const createResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: uniqueCode,
      name: 'API 测试项目',
      description: '只在临时数据库中写入',
      source_type: 'SERVER',
      status: 'RUNNING',
      default_url: 'https://example.com/project',
      tags: ['测试'],
    }),
  })
  assert.equal(createResponse.status, 201)
  const project = await createResponse.json()
  assert.equal(project.name, 'API 测试项目')
  assert.equal(project.source_type, 'SERVER')
  assert.match(project.default_url, /^https:\/\/example\.com\/project\/?$/)

  const updateResponse = await request(`/api/projects/${project.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      ...project,
      project_code: uniqueCode,
      name: 'API 测试项目（已更新）',
      status: 'MAINTENANCE',
    }),
  })
  assert.equal(updateResponse.status, 200)
  assert.equal((await updateResponse.json()).status, 'MAINTENANCE')

  const detailResponse = await request(`/api/projects/${project.id}`)
  assert.equal(detailResponse.status, 200)
  assert.equal((await detailResponse.json()).name, 'API 测试项目（已更新）')

  const deleteResponse = await request(`/api/projects/${project.id}`, { method: 'DELETE' })
  assert.equal(deleteResponse.status, 204)
  assert.equal((await request(`/api/projects/${project.id}`)).status, 404)
  const activityResponse = await request('/api/activity')
  const activity = await activityResponse.json() as { action: string; detail: string }[]
  assert(activity.some((item) => item.action === 'DELETED' && item.detail.includes('API 测试项目（已更新）')))
})

test('profile and preferences persist for the session user', async () => {
  const profileResponse = await request('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify({ name: '测试用户' }),
  })
  assert.equal(profileResponse.status, 200)
  assert.equal((await profileResponse.json()).name, '测试用户')

  const preferenceResponse = await request('/api/preferences', {
    method: 'PATCH',
    body: JSON.stringify({ compact: true, project_view: 'list', sorting: 'name' }),
  })
  assert.equal(preferenceResponse.status, 200)
  assert.deepEqual(await preferenceResponse.json(), {
    compact: true,
    projectView: 'list',
    sorting: 'name',
  })

  const meResponse = await request('/api/auth/me')
  const user = await meResponse.json()
  assert.equal(user.name, '测试用户')
  assert.deepEqual(user.preferences, { compact: true, projectView: 'list', sorting: 'name' })
})

test('project URLs reject unsupported protocols', async () => {
  const response = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: 'INVALID-URL',
      name: '非法地址',
      default_url: 'javascript:alert(1)',
    }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).message, '项目地址必须是有效的 HTTP 或 HTTPS URL')
})

test('project codes contain letters or numbers in addition to hyphens', async () => {
  const invalid = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: '--',
      name: 'Invalid code',
      description: 'Project code must not only contain hyphens.',
    }),
  })
  assert.equal(invalid.status, 400)

  const valid = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: 'VALID-CODE',
      name: 'Valid code',
      description: 'Project code contains letters and hyphens.',
    }),
  })
  assert.equal(valid.status, 201)
})

test('projects reject a category that does not exist', async () => {
  const response = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `MISSING-CATEGORY-${Date.now()}`,
      name: 'Invalid category',
      category_id: 99999999,
    }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).message, '项目分类不存在')
})

test('health checks only probe the saved project endpoint at loopback', async () => {
  const createResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `SSRF-${Date.now()}`,
      name: 'SSRF safety test',
      default_url: `${baseUrl}/api/health`,
    }),
  })
  assert.equal(createResponse.status, 201)
  const project = await createResponse.json()

  const checkResponse = await request(`/api/projects/${project.id}/check`, { method: 'POST' })
  assert.equal(checkResponse.status, 200)
  const check = await checkResponse.json() as { status: string; http_status: number }
  assert.equal(check.status, 'RUNNING')
  assert.equal(check.http_status, 200)
  const row = db.prepare('SELECT status, http_status FROM health_checks WHERE project_id = ? ORDER BY id DESC LIMIT 1')
    .get(project.id) as { status: string; http_status: number | null }
  assert.equal(row.status, 'RUNNING')
  assert.equal(row.http_status, 200)
})

test('category and resource APIs return consistent validation and missing-record errors', async () => {
  const missingCategory = await request('/api/categories/99999999', {
    method: 'PUT',
    body: JSON.stringify({ name: '不存在', color: '#3e63dd', icon: 'layers' }),
  })
  assert.equal(missingCategory.status, 404)

  const missingResourceProject = await request('/api/projects/99999999/resources', {
    method: 'POST',
    body: JSON.stringify({ title: '不存在', type: 'DOC' }),
  })
  assert.equal(missingResourceProject.status, 404)

  const resourceProjectResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `RESOURCE-VALIDATION-${Date.now()}`,
      name: '资源校验测试项目',
    }),
  })
  assert.equal(resourceProjectResponse.status, 201)
  const resourceProject = await resourceProjectResponse.json()

  const invalidResource = await request(`/api/projects/${resourceProject.id}/resources`, {
    method: 'POST',
    body: JSON.stringify({ title: '非法类型', type: 'UNKNOWN' }),
  })
  assert.equal(invalidResource.status, 400)

  const emptyResource = await request(`/api/projects/${resourceProject.id}/resources`, {
    method: 'POST',
    body: JSON.stringify({ title: '空地址', type: 'LINK', url: '' }),
  })
  assert.equal(emptyResource.status, 201)
  const resource = await emptyResource.json()
  assert.equal(resource.url, '')

  const createdCategory = await request('/api/categories', {
    method: 'POST',
    body: JSON.stringify({ name: `测试分类-${Date.now()}`, color: '#3e63dd', icon: 'layers' }),
  })
  assert.equal(createdCategory.status, 201)
  const category = await createdCategory.json()

  const duplicateCategory = await request('/api/categories', {
    method: 'POST',
    body: JSON.stringify({ name: category.name, color: '#3e63dd', icon: 'layers' }),
  })
  assert.equal(duplicateCategory.status, 409)

  const deletedCategory = await request(`/api/categories/${category.id}`, { method: 'DELETE' })
  assert.equal(deletedCategory.status, 204)
  assert.equal((await request(`/api/categories/${category.id}`, { method: 'DELETE' })).status, 404)
})

test('resources can be edited without changing project ownership', async () => {
  const projectResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `RESOURCE-${Date.now()}`,
      name: '资源编辑测试项目',
    }),
  })
  assert.equal(projectResponse.status, 201)
  const project = await projectResponse.json()

  const created = await request(`/api/projects/${project.id}/resources`, {
    method: 'POST',
    body: JSON.stringify({
      title: '设计稿',
      type: 'DESIGN',
      url: 'https://example.com/design',
    }),
  })
  assert.equal(created.status, 201)
  const resource = await created.json()

  const updated = await request(`/api/resources/${resource.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      title: '设计文档',
      type: 'DOC',
      url: 'https://example.com/docs',
    }),
  })
  assert.equal(updated.status, 200)
  const editedResource = await updated.json()
  assert.equal(editedResource.project_id, project.id)
  assert.equal(editedResource.title, '设计文档')
  assert.equal(editedResource.type, 'DOC')
  assert.equal(editedResource.url, 'https://example.com/docs')

  const invalid = await request(`/api/resources/${resource.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      title: '非法地址',
      type: 'DOC',
      url: 'javascript:alert(1)',
    }),
  })
  assert.equal(invalid.status, 400)

  const missing = await request('/api/resources/99999999', {
    method: 'PUT',
    body: JSON.stringify({
      title: '不存在',
      type: 'DOC',
      url: 'https://example.com/docs',
    }),
  })
  assert.equal(missing.status, 404)
})

test('resource center excludes resources from archived projects', async () => {
  const projectResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ project_code: `ARCHIVE-RES-${Date.now()}`, name: '归档资料测试' }),
  })
  assert.equal(projectResponse.status, 201)
  const project = await projectResponse.json()
  const resourceResponse = await request(`/api/projects/${project.id}/resources`, {
    method: 'POST',
    body: JSON.stringify({ title: '隐藏资料', type: 'DOC', url: 'https://example.com/resource' }),
  })
  assert.equal(resourceResponse.status, 201)
  const resource = await resourceResponse.json()
  assert.equal((await request(`/api/projects/${project.id}/archive`, { method: 'PATCH' })).status, 200)
  const visibleResources = await (await request('/api/resources')).json() as { id: number }[]
  assert.equal(visibleResources.some((item) => item.id === resource.id), false)
})

test('tag management supports normalized uniqueness, edits, usage counts, and safe deletion', async () => {
  const suffix = Date.now().toString(36)
  const invalid = await request('/api/tags', {
    method: 'POST',
    body: JSON.stringify({ name: '', color: 'not-a-color' }),
  })
  assert.equal(invalid.status, 400)
  assert.equal((await invalid.json()).message, '标签名称需为 1 至 40 个字符')

  const invalidColor = await request('/api/tags', {
    method: 'POST',
    body: JSON.stringify({ name: `颜色-${suffix}`, color: 'not-a-color' }),
  })
  assert.equal(invalidColor.status, 400)
  assert.equal((await invalidColor.json()).message, '标签颜色格式不正确')

  const name = `接口标签-${suffix}`
  const createResponse = await request('/api/tags', {
    method: 'POST',
    body: JSON.stringify({
      name: ` ${name} `,
      color: '#0f8b75',
      description: '标签接口集成测试',
    }),
  })
  assert.equal(createResponse.status, 201)
  const tag = await createResponse.json()
  assert.equal(tag.name, name)
  assert.equal(tag.project_count, 0)

  const normalizedDuplicate = await request('/api/tags', {
    method: 'POST',
    body: JSON.stringify({ name: ` ${name.toUpperCase()} `, color: '#0f8b75' }),
  })
  assert.equal(normalizedDuplicate.status, 409)

  const updateResponse = await request(`/api/tags/${tag.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: `${name}-更新`,
      color: '#cf6c25',
      description: '已更新',
    }),
  })
  assert.equal(updateResponse.status, 200)
  assert.equal((await updateResponse.json()).color, '#cf6c25')

  const projectResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `TAG-PROJECT-${suffix}`,
      name: '标签关联测试',
      tag_ids: [tag.id],
    }),
  })
  assert.equal(projectResponse.status, 201)
  const project = await projectResponse.json()
  assert.equal(project.tag_details[0].id, tag.id)
  assert.deepEqual(project.tags, [`${name}-更新`])
  assert.equal((await (await request(`/api/tags/${tag.id}`)).json()).project_count, 1)

  const usedDelete = await request(`/api/tags/${tag.id}`, { method: 'DELETE' })
  assert.equal(usedDelete.status, 409)

  const invalidTag = await request(`/api/projects/${project.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      project_code: `TAG-PROJECT-${suffix}`,
      name: '标签关联测试',
      tag_ids: [99999999],
    }),
  })
  assert.equal(invalidTag.status, 404)

  const detached = await request(`/api/projects/${project.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      project_code: `TAG-PROJECT-${suffix}`,
      name: '标签关联测试',
      tag_ids: [],
    }),
  })
  assert.equal(detached.status, 200)
  assert.deepEqual((await detached.json()).tags, [])

  assert.equal((await request(`/api/projects/${project.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await request(`/api/tags/${tag.id}`, { method: 'DELETE' })).status, 204)
})

test('project tag filtering combines tags with AND and ignores client usage counts', async () => {
  const suffix = `${Date.now()}-multi`
  const tagIds: number[] = []
  for (const name of [`组合A-${suffix}`, `组合B-${suffix}`]) {
    const created = await request('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name, color: '#346fa6' }),
    })
    assert.equal(created.status, 201)
    tagIds.push((await created.json()).id)
  }

  const bothResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `AND-BOTH-${suffix.toUpperCase()}`,
      name: '两个标签项目',
      tag_ids: tagIds,
    }),
  })
  assert.equal(bothResponse.status, 201)
  const bothProject = await bothResponse.json()
  const oneResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `AND-ONE-${suffix.toUpperCase()}`,
      name: '单标签项目',
      tag_ids: [tagIds[0]],
    }),
  })
  assert.equal(oneResponse.status, 201)
  const oneProject = await oneResponse.json()

  const filtered = await (await request(`/api/projects?tags=${tagIds.join(',')}`)).json() as { id: number }[]
  assert.deepEqual(filtered.map((item) => item.id), [bothProject.id])
  assert.equal((await request(`/api/projects?tags=${tagIds[0]},invalid`)).status, 400)
  const tagProjects = await (await request(`/api/tags/${tagIds[0]}/projects`)).json() as { id: number }[]
  assert(tagProjects.some((item) => item.id === bothProject.id))
  assert(tagProjects.some((item) => item.id === oneProject.id))

  assert.equal((await request(`/api/projects/${bothProject.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await request(`/api/projects/${oneProject.id}`, { method: 'DELETE' })).status, 204)
  for (const id of tagIds) assert.equal((await request(`/api/tags/${id}`, { method: 'DELETE' })).status, 204)
})

test('project tag association API validates input and stays transactionally synchronized', async () => {
  const suffix = `${Date.now()}-association`
  const tagIds: number[] = []
  for (const name of [`关联A-${suffix}`, `关联B-${suffix}`]) {
    const response = await request('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name, color: '#346fa6' }),
    })
    assert.equal(response.status, 201)
    tagIds.push((await response.json()).id)
  }

  const projectResponse = await request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `ASSOCIATION-${Date.now()}`,
      name: '标签专用关联接口测试',
    }),
  })
  assert.equal(projectResponse.status, 201)
  const project = await projectResponse.json()

  const invalidBody = await request(`/api/projects/${project.id}/tags`, {
    method: 'PUT',
    body: JSON.stringify({ tag_ids: 'not-an-array' }),
  })
  assert.equal(invalidBody.status, 400)
  const invalidId = await request(`/api/projects/${project.id}/tags`, {
    method: 'PUT',
    body: JSON.stringify({ tag_ids: [0] }),
  })
  assert.equal(invalidId.status, 400)
  const unknownTag = await request(`/api/projects/${project.id}/tags`, {
    method: 'PUT',
    body: JSON.stringify({ tag_ids: [99999999] }),
  })
  assert.equal(unknownTag.status, 404)
  assert.equal((await request('/api/projects/99999999/tags')).status, 404)
  const missingProject = await request('/api/projects/99999999/tags', {
    method: 'PUT',
    body: JSON.stringify({ tag_ids: tagIds }),
  })
  assert.equal(missingProject.status, 404)

  const duplicateIds = await request(`/api/projects/${project.id}/tags`, {
    method: 'PUT',
    body: JSON.stringify({ tag_ids: [...tagIds, tagIds[0]] }),
  })
  assert.equal(duplicateIds.status, 200)
  assert.deepEqual((await duplicateIds.json()).map((tag: { id: number }) => tag.id), tagIds)

  const updatedTag = await request(`/api/tags/${tagIds[0]}`, {
    method: 'PUT',
    body: JSON.stringify({ name: `关联A-改名-${suffix}`, color: '#0f8b75', description: '改名后同步兼容字段' }),
  })
  assert.equal(updatedTag.status, 200)
  const projectWithRenamedTag = await (await request(`/api/projects/${project.id}`)).json()
  assert(projectWithRenamedTag.tags.includes(`关联A-改名-${suffix}`))

  const cleared = await request(`/api/projects/${project.id}/tags`, {
    method: 'PUT',
    body: JSON.stringify({ tag_ids: [] }),
  })
  assert.equal(cleared.status, 200)
  assert.deepEqual(await cleared.json(), [])
  assert.deepEqual((await (await request(`/api/projects/${project.id}`)).json()).tags, [])

  assert.equal((await request(`/api/projects/${project.id}`, { method: 'DELETE' })).status, 204)
  for (const id of tagIds) assert.equal((await request(`/api/tags/${id}`, { method: 'DELETE' })).status, 204)
})
