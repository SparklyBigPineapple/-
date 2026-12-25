import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const baseUrl = (process.env.HUB_SMOKE_URL ?? 'http://127.0.0.1:4177').replace(/\/$/, '')
const account = {
  email: process.env.HUB_ADMIN_EMAIL ?? 'admin@projecthub.local',
  password: process.env.HUB_ADMIN_PASSWORD ?? 'hub123456',
}
const preparedRelease = JSON.parse(
  fs.readFileSync(path.resolve('data/release/build-meta.json'), 'utf8'),
) as { build_id: string }
const expectedBuildId = process.env.HUB_EXPECTED_BUILD_ID?.trim() || preparedRelease.build_id
const demoCodes = ['CLOUD-NOTE', 'PIXEL-FORGE', 'METRIC-LENS', 'CLI-DECK', 'DOC-PILOT', 'LOCAL-SCOPE']
const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
const checks: { name: string; detail: string }[] = []
let cookie = ''
let projectId: number | null = null
const tagIds: number[] = []

function pass(name: string, detail: string) {
  checks.push({ name, detail })
}

async function request(pathname: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  if (cookie) headers.set('Cookie', cookie)
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(15_000),
  })
  return response
}

async function jsonResponse<T>(pathname: string, init: RequestInit = {}) {
  const response = await request(pathname, init)
  const text = await response.text()
  assert(response.ok, `${init.method ?? 'GET'} ${pathname} 期望成功，实际 ${response.status}: ${text.slice(0, 200)}`)
  return { response, data: text ? JSON.parse(text) as T : undefined }
}

async function cleanup() {
  if (!cookie) return
  if (projectId) {
    const response = await request(`/api/projects/${projectId}`, { method: 'DELETE' }).catch(() => null)
    if (response?.ok || response?.status === 404) projectId = null
  }
  for (const id of [...tagIds].reverse()) {
    const response = await request(`/api/tags/${id}`, { method: 'DELETE' }).catch(() => null)
    if (response?.ok || response?.status === 404) tagIds.splice(tagIds.indexOf(id), 1)
  }
}

try {
  const indexResponse = await request('/')
  assert.equal(indexResponse.status, 200, `首页返回 ${indexResponse.status}`)
  const indexBody = await indexResponse.text()
  assert(indexBody.includes('<div id="app">'), '首页未返回前端应用入口')
  const assetPaths = [...indexBody.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1])
  assert(assetPaths.length >= 2, '首页未包含预期的 JavaScript 与 CSS 静态资源')
  for (const assetPath of assetPaths) {
    const assetResponse = await request(assetPath)
    assert.equal(assetResponse.status, 200, `静态资源 ${assetPath} 返回 ${assetResponse.status}`)
    assert(Number(assetResponse.headers.get('content-length') ?? 1) > 0, `静态资源 ${assetPath} 为空`)
    await assetResponse.body?.cancel()
  }
  assert.equal(indexResponse.headers.get('x-powered-by'), null, 'X-Powered-By 响应头未关闭')
  assert.match(indexResponse.headers.get('content-security-policy') ?? '', /frame-ancestors 'self'/, 'CSP 未配置 frame-ancestors')
  pass('首页与静态资源', `${indexResponse.status}，${assetPaths.length} 个构建资源可加载，CSP 生效`)

  const { response: healthResponse, data: health } = await jsonResponse<{
    status: string
    service: string
    version: string
    build_id: string
    database: { connected: boolean; project_count: number }
  }>('/api/health')
  assert.equal(health.status, 'ok')
  assert.equal(health.service, 'personal-project-hub')
  assert.equal(health.build_id, expectedBuildId, `运行版本 ${health.build_id} 与预期 ${expectedBuildId} 不一致`)
  assert.equal(health.database.connected, true)
  assert.equal(health.database.project_count, 1, `健康检查项目数为 ${health.database.project_count}`)
  const healthText = JSON.stringify(health)
  assert(!healthText.includes('HUB_JWT_SECRET'), '健康接口泄露敏感配置')
  assert(!/project-hub\.db/i.test(healthText), '健康接口泄露数据库文件信息')
  assert.equal(healthResponse.headers.get('cache-control'), null)
  pass('版本与健康检查', `版本 ${health.version}，构建 ${health.build_id}，数据库连接正常`)

  const anonymous = await request('/api/dashboard')
  assert.equal(anonymous.status, 401, `匿名访问受保护 API 返回 ${anonymous.status}`)
  assert.equal(anonymous.headers.get('set-cookie'), null)
  pass('未授权访问', '匿名访问 /api/dashboard 返回 401')

  const loginResponse = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(account),
  })
  assert.equal(loginResponse.status, 200, `登录返回 ${loginResponse.status}`)
  const setCookie = loginResponse.headers.get('set-cookie') ?? ''
  assert.match(setCookie, /hub_session=.*HttpOnly/i, '登录 Cookie 未设置 HttpOnly')
  assert.match(setCookie, /SameSite=Strict/i, '登录 Cookie 未设置 SameSite=Strict')
  cookie = setCookie.split(';')[0]
  await loginResponse.body?.cancel()
  pass('登录认证', '登录成功，HttpOnly 与 SameSite=Strict 会话 Cookie 生效')

  const { data: currentProjects } = await jsonResponse<{
    id: number; project_code: string; favorite: boolean; archived: boolean
  }[]>('/api/projects')
  const { data: archivedProjects } = await jsonResponse<{ project_code: string }[]>('/api/projects?archive=true')
  const allCodes = new Set([...currentProjects, ...archivedProjects].map((project) => project.project_code))
  assert.equal(currentProjects.length, 1)
  assert(allCodes.has('ECMS'), 'ECMS 项目缺失')
  for (const code of demoCodes) assert(!allCodes.has(code), `演示项目仍存在: ${code}`)
  pass('真实项目', '仅保留 ECMS，6 个演示项目均不存在')

  const { data: initialTags } = await jsonResponse<{
    id: number; name: string; project_count: number
  }[]>('/api/tags')
  const { data: dashboard } = await jsonResponse<{ categories: unknown[] }>('/api/dashboard')
  assert(Array.isArray(dashboard.categories), 'Dashboard 分类统计不可读')
  const { data: monitoring } = await jsonResponse<{ projects: unknown[]; history: unknown[] }>('/api/monitoring')
  assert(Array.isArray(monitoring.projects) && Array.isArray(monitoring.history), '运行监控接口结构不完整')
  const { data: resources } = await jsonResponse<unknown[]>('/api/resources')
  assert(Array.isArray(resources), '资源中心接口结构不正确')
  pass('原有业务只读回归', `标签 ${initialTags.length} 个，Dashboard、监控与资源中心接口可读取`)

  const tagBase = `发布冒烟-${runId}`
  const { data: firstTag } = await jsonResponse<{ id: number; name: string; project_count: number }>('/api/tags', {
    method: 'POST',
    body: JSON.stringify({ name: tagBase, color: '#346fa6', description: '4177 发布验收临时标签' }),
  })
  tagIds.push(firstTag.id)
  assert.equal(firstTag.project_count, 0)

  const duplicate = await request('/api/tags', {
    method: 'POST',
    body: JSON.stringify({ name: tagBase.toUpperCase(), color: '#0f8b75' }),
  })
  assert.equal(duplicate.status, 409, `重复标签返回 ${duplicate.status}`)
  await duplicate.body?.cancel()

  const { data: secondTag } = await jsonResponse<{ id: number }>('/api/tags', {
    method: 'POST',
    body: JSON.stringify({ name: `${tagBase}-第二`, color: '#0f8b75' }),
  })
  tagIds.push(secondTag.id)

  const { data: updatedTag } = await jsonResponse<{ name: string; color: string }>(`/api/tags/${firstTag.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: `${tagBase}-更新`, color: '#cf6c25', description: '已修改' }),
  })
  assert.equal(updatedTag.color, '#cf6c25')
  const { data: tagDetail } = await jsonResponse<{ id: number; name: string }>(`/api/tags/${firstTag.id}`)
  assert.equal(tagDetail.name, `${tagBase}-更新`)
  pass('标签 CRUD', '创建、规范化重复拦截、编辑与详情读取均通过真实数据库')

  const { data: project } = await jsonResponse<{
    id: number; project_code: string; tags: string[]; tag_details: { id: number }[]
  }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      project_code: `SMOKE-${runId.toUpperCase()}`,
      name: `发布冒烟项目 ${runId}`,
      description: '仅在发布验收期间存在的临时项目',
      status: 'UNKNOWN',
      source_type: 'LOCAL',
      tag_ids: tagIds,
    }),
  })
  projectId = project.id
  assert.deepEqual(project.tag_details.map((tag) => tag.id).sort(), [...tagIds].sort())

  const { data: projectTags } = await jsonResponse<{ id: number }[]>(`/api/projects/${projectId}/tags`)
  assert.equal(projectTags.length, 2)
  const { data: tagProjects } = await jsonResponse<{ id: number }[]>(`/api/tags/${firstTag.id}/projects`)
  assert(tagProjects.some((item) => item.id === projectId))
  const { data: filtered } = await jsonResponse<{ id: number }[]>(
    `/api/projects?search=${encodeURIComponent(`发布冒烟项目 ${runId}`)}&tags=${tagIds.join(',')}`,
  )
  assert.deepEqual(filtered.map((item) => item.id), [projectId])

  const { data: afterDetach } = await jsonResponse<{ id: number }[]>(`/api/projects/${projectId}/tags`, {
    method: 'PUT',
    body: JSON.stringify({ tag_ids: [secondTag.id] }),
  })
  assert.deepEqual(afterDetach.map((tag) => tag.id), [secondTag.id])
  const { data: updatedTagDetail } = await jsonResponse<{ project_count: number }>(`/api/tags/${firstTag.id}`)
  assert.equal(updatedTagDetail.project_count, 0)
  pass('项目标签关联', '项目创建关联两标签、项目标签读取、标签项目反查、组合筛选和解除关联均通过')

  const usedTagDelete = await request(`/api/tags/${secondTag.id}`, { method: 'DELETE' })
  assert.equal(usedTagDelete.status, 409, `删除使用中的标签返回 ${usedTagDelete.status}`)
  await usedTagDelete.body?.cancel()
  const projectDelete = await request(`/api/projects/${projectId}`, { method: 'DELETE' })
  assert.equal(projectDelete.status, 204)
  await projectDelete.body?.cancel()
  projectId = null
  for (const id of [...tagIds].reverse()) {
    const response = await request(`/api/tags/${id}`, { method: 'DELETE' })
    assert.equal(response.status, 204, `删除临时标签 ${id} 返回 ${response.status}`)
    await response.body?.cancel()
    tagIds.splice(tagIds.indexOf(id), 1)
  }
  pass('关联清理', '使用中标签被 409 保护；删除临时项目后清理两个专用标签')

  const { data: finalTags } = await jsonResponse<{ id: number; name: string }[]>('/api/tags')
  assert.deepEqual(finalTags.map((tag) => tag.id).sort((a, b) => a - b), initialTags.map((tag) => tag.id).sort((a, b) => a - b))
  const { data: afterProjects } = await jsonResponse<{ id: number }[]>('/api/projects')
  assert(!afterProjects.some((item) => item.id === project?.id))
  pass('临时数据清理核验', `标签恢复为 ${finalTags.length} 个，临时项目与关联已无残留`)

  const logoutResponse = await request('/api/auth/logout', { method: 'POST' })
  assert.equal(logoutResponse.status, 204)
  await logoutResponse.body?.cancel()
  cookie = ''
  const afterLogout = await request('/api/dashboard')
  assert.equal(afterLogout.status, 401)
  await afterLogout.body?.cancel()
  pass('退出登录', '退出后 Cookie 会话失效，受保护 API 返回 401')

  const results = {
    status: 'passed',
    baseUrl,
    expectedBuildId,
    checks: checks.length,
    results: checks,
  }
  const evidenceTimestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const evidenceDirectory = path.resolve(
    process.env.HUB_SMOKE_EVIDENCE_DIR ?? '.stage4-isolation',
  )
  fs.mkdirSync(evidenceDirectory, { recursive: true })
  fs.writeFileSync(
    process.env.HUB_SMOKE_EVIDENCE_FILE
      ? path.resolve(process.env.HUB_SMOKE_EVIDENCE_FILE)
      : path.join(evidenceDirectory, `release-smoke-result-${evidenceTimestamp}.json`),
    `${JSON.stringify(results, null, 2)}\n`,
    { flag: 'wx' },
  )
  console.log(JSON.stringify(results, null, 2))
} finally {
  const cleanupLogin = cookie ? null : await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(account),
  }).catch(() => null)
  if (!cookie && cleanupLogin?.ok) cookie = (cleanupLogin.headers.get('set-cookie') ?? '').split(';')[0]
  await cleanup()
  if (cookie) {
    const cleanupLogout = await request('/api/auth/logout', { method: 'POST' }).catch(() => null)
    await cleanupLogout?.body?.cancel()
  }
  if (projectId || tagIds.length) {
    process.exitCode = 1
    console.error(JSON.stringify({ error: '临时数据未能完全清理', projectId, tagIds }))
  }
}
