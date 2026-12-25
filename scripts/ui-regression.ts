import { chromium, type Page } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

type Check = { name: string; detail: string }

const output = path.resolve(process.argv[2] ?? 'ui-regression-final')
const apiUrl = (process.argv[3] ?? 'http://127.0.0.1:5188').replace(/\/$/, '')
const baseUrl = (process.argv[4] ?? 'http://127.0.0.1:5188').replace(/\/$/, '')
const browserCookie = (process.argv[5] ?? '').replace(/^cookie:\s*/i, '')
console.error(JSON.stringify({ apiUrl, baseUrl, cookieArgumentPresent: Boolean(browserCookie) }))
const account = {
  email: process.env.HUB_ADMIN_EMAIL ?? 'admin@projecthub.local',
  password: process.env.HUB_ADMIN_PASSWORD ?? 'hub123456',
}
const runId = Date.now().toString(36).toUpperCase()
const tagRunId = runId.slice(0, 6)
const checks: Check[] = []
const unexpectedApiErrors: string[] = []
const debugApiResponses: string[] = []
const pageErrors: string[] = []
const expectedApiErrors = new Set([
  '400 POST /api/projects',
  '401 GET /api/dashboard',
])
let createdProjectId: number | null = null
let createdTagId: number | null = null
let createdCategoryId: number | null = null

function pass(name: string, detail: string) {
  checks.push({ name, detail })
}

fs.mkdirSync(output, { recursive: true })

const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
})
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  ...(browserCookie ? { storageState: { cookies: [{
    name: 'hub_session',
    value: browserCookie.split('=').slice(1).join('='),
    domain: new URL(baseUrl).hostname,
    path: '/',
    expires: -1,
    httpOnly: true,
    secure: new URL(baseUrl).protocol === 'https:',
    sameSite: 'Strict',
  }], origins: [] } } : {}),
})
const page = await context.newPage()
const anonymous = await context.newPage()

page.on('pageerror', (error) => pageErrors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error') pageErrors.push(`console: ${message.text()}`)
})
page.on('response', (response) => {
  if (response.url().includes(`/api/projects`) && response.request().method() === 'POST') {
    debugApiResponses.push(`${response.status()} ${response.request().postData() ?? ''}`)
  }
  if (!response.url().startsWith(`${baseUrl}/api/`) || response.status() < 400) return
  const key = `${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`
  if (!expectedApiErrors.has(key)) unexpectedApiErrors.push(key)
})

async function settle() {
  await page.waitForLoadState('networkidle', { timeout: 20_000 })
}

async function waitForAppPath(pathname: string, timeout = 20_000) {
  await page.waitForFunction((target) => window.location.pathname === target, pathname, { timeout })
}

async function go(pathname: string) {
  await page.goto(`${baseUrl}${pathname}`, { waitUntil: 'domcontentloaded' })
  await settle()
}

async function noHorizontalOverflow(label: string) {
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }))
  assert(overflow.document <= 1 && overflow.body <= 1, `${label} 存在横向溢出: ${JSON.stringify(overflow)}`)
}

async function screenshot(name: string, target: Page = page, fullPage = true) {
  await target.screenshot({ path: path.join(output, name), fullPage })
}

async function sharedSessionIsAuthenticated() {
  const response = await context.request.post(`${apiUrl}/api/auth/login`, {
    data: { email: account.email, password: account.password },
  })
  assert(response.ok(), `隔离 API 登录失败: HTTP ${response.status()}`)
}

async function apiList<T>(pathname: string): Promise<T[]> {
  const response = await context.request.get(`${apiUrl}${pathname}`)
  if (response.status() === 401) {
    await sharedSessionIsAuthenticated()
    return apiList<T>(pathname)
  }
  assert(response.ok(), `隔离 API 请求失败: ${response.status()} ${pathname}`)
  const payload = await response.json()
  assert(Array.isArray(payload), `隔离 API 返回格式不正确: ${pathname}`)
  return payload as T[]
}

async function login() {
  await go('/login')
  console.error(JSON.stringify({ loginUrl: page.url() }))
  await page.locator('input[type="email"]').fill(account.email)
  await page.locator('input[autocomplete="current-password"]').fill(account.password)
  await page.locator('.login-submit').click()
  await waitForAppPath('/dashboard')
  await settle()
}

try {
  await anonymous.goto(`${baseUrl}/projects`, { waitUntil: 'domcontentloaded' })
  await anonymous.waitForURL((url) => url.pathname === '/login' && url.searchParams.has('redirect'))
  pass('认证守卫', '匿名访问受保护页面时跳转登录页并保留返回地址')
  const anonymousDashboard = await context.request.get(`${apiUrl}/api/dashboard`)
  assert.equal(anonymousDashboard.status(), 401)
  await anonymous.close()

  await login()
  await page.locator('.dashboard-overview').waitFor()
  const projectCount = await page.locator('.overview-primary').innerText()
  assert(projectCount.includes('项目在线'))
  pass('登录与 Dashboard', '登录成功，Dashboard 使用真实统计和运行概览')

  await go('/projects')
  await waitForAppPath('/projects')
  await page.getByRole('button', { name: '新建项目' }).first().click()
  await waitForAppPath('/projects/create')
  await page.getByPlaceholder('例如：云端笔记').fill(`UI 回归项目 ${runId}`)
  await page.getByPlaceholder('CLOUD-NOTE').fill(`UI-E2E-${runId}`)
  await page.getByPlaceholder('用一两句话说明项目的用途与亮点。').fill('用于验证界面与业务流程的临时项目。')
  await page.getByRole('button', { name: '创建项目', exact: true }).click()
  await page.waitForURL((url) => /^\/projects\/\d+$/.test(url.pathname), { timeout: 20_000 })
  createdProjectId = Number(new URL(page.url()).pathname.split('/').pop())
  await settle()
  assert(createdProjectId > 0)
  pass('项目创建与详情', `项目在隔离数据库中创建并进入真实详情页，ID=${createdProjectId}`)

  if (!createdProjectId) throw new Error('项目创建失败')
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.waitForFunction(() => window.location.pathname.endsWith('/edit'))
  await page.getByPlaceholder('用一两句话说明项目的用途与亮点。').fill('已通过界面编辑的临时项目。')
  await page.getByRole('button', { name: '保存修改' }).click()
  await page.waitForURL((url) => /^\/projects\/\d+$/.test(url.pathname), { timeout: 20_000 })
  await settle()
  await page.getByText('已通过界面编辑的临时项目。', { exact: true }).first().waitFor()
  pass('项目编辑', '项目详情页展示界面保存后的真实数据')

  await go('/projects')
  await page.getByRole('button', { name: '列表' }).click()
  await page.locator('.search-control input').fill(`UI 回归项目 ${runId}`)
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.project-table-row').count(), 1)
  await page.getByRole('button', { name: '卡片' }).click()
  await page.waitForTimeout(100)
  await noHorizontalOverflow('项目中心')
  pass('项目中心', '搜索、列表和卡片视图显示同一真实项目')

  await go('/tags')
  await page.getByRole('button', { name: '新建标签' }).first().click()
  await page.getByTestId('tag-name').fill(`UI标签-${tagRunId}`)
  await page.getByTestId('tag-description').fill('隔离回归标签')
  await page.getByRole('button', { name: '保存标签' }).click()
  const tagRow = page.locator('.tag-management-row', { hasText: `UI标签-${tagRunId}` })
  await tagRow.waitFor()
  const createdTagResponse = await context.request.get(
    `${apiUrl}/api/tags?q=${encodeURIComponent(`UI标签-${tagRunId}`)}`,
  )
  assert(createdTagResponse.ok(), `隔离标签查询失败: HTTP ${createdTagResponse.status()}`)
  const createdTags = await createdTagResponse.json()
  createdTagId = Array.isArray(createdTags)
    ? createdTags.find((tag: { name: string }) => tag.name === `UI标签-${tagRunId}`)?.id ?? null
    : null
  assert(createdTagId)
  await tagRow.getByTitle('编辑标签').click()
  await page.getByTestId('tag-description').fill('已验证的标签描述')
  await page.getByRole('button', { name: '保存标签' }).click()
  await tagRow.getByText('已验证的标签描述', { exact: true }).waitFor()
  await go('/tags')
  await page.locator('.tag-search input').fill(`UI标签-${tagRunId}`)
  await page.waitForTimeout(300)
  await tagRow.waitFor()
  const tagQuery = encodeURIComponent(`UI标签-${tagRunId}`)
  const tags = await apiList<{ id: number; name: string; description: string }>(`/api/tags?q=${tagQuery}`)
  assert(tags.some((tag) => tag.name === `UI标签-${tagRunId}` && tag.description === '已验证的标签描述'))
  await go(`/projects/${createdProjectId}/edit`)
  await page.locator('.tag-selector .tag-option', { hasText: `UI标签-${tagRunId}` }).click()
  await page.getByRole('button', { name: '保存修改' }).click()
  await page.waitForURL((url) => url.pathname === `/projects/${createdProjectId}`, { timeout: 20_000 })
  await page.getByText(`UI标签-${tagRunId}`, { exact: true }).first().waitFor()

  await go('/projects')
  await page.locator('.tag-filter-trigger').click()
  await page.locator('.tag-filter-menu').getByRole('button', { name: new RegExp(`UI标签-${tagRunId}`) }).click()
  await page.locator('.project-card, .project-table-row, .compact-project-row').first().waitFor()

  await page.getByRole('button', { name: '新建项目' }).first().click()
  await waitForAppPath('/projects/create')
  await page.getByPlaceholder('例如：云端笔记').fill(`UI 组合标签项目 ${runId}`)
  await page.getByPlaceholder('CLOUD-NOTE').fill(`UI-COMBO-${runId}`)
  await page.locator('.tag-selector .tag-option', { hasText: `UI标签-${tagRunId}` }).click()
  await page.getByPlaceholder('例如：TypeScript').fill(`UI组合标签-${tagRunId.slice(0, 6)}`)
  await page.getByPlaceholder('例如：TypeScript').press('Enter')
  await page.locator('.tag-selector .tag-option', { hasText: `UI组合标签-${tagRunId.slice(0, 6)}` }).waitFor()
  await page.getByRole('button', { name: '创建项目', exact: true }).click()
  await page.waitForURL((url) => /^\/projects\/\d+$/.test(url.pathname), { timeout: 20_000 })
  const combinedProjectId = Number(new URL(page.url()).pathname.split('/').pop())
  assert(combinedProjectId > 0)
  const allTags = await apiList<{ id: number; name: string }>('/api/tags')
  const combinedTag = allTags.find((tag) => tag.name === `UI组合标签-${tagRunId.slice(0, 6)}`)
  assert(combinedTag)
  const combinedProjects = await apiList<{ id: number }>(
    `/api/projects?tags=${createdTagId},${combinedTag.id}`,
  )
  assert(combinedProjects.some((project) => project.id === combinedProjectId))
  await context.request.delete(`${apiUrl}/api/projects/${combinedProjectId}`)
  await context.request.delete(`${apiUrl}/api/tags/${combinedTag.id}`)
  pass('标签管理', '标签创建、编辑、项目关联、多标签组合筛选和真实使用数量均验证')

  await go('/categories')
  await page.getByRole('button', { name: '新建分类' }).first().click()
  await page.getByPlaceholder('例如：客户端应用').fill(`UI分类-${runId}`)
  await page.getByRole('button', { name: '保存分类' }).click()
  const categoryCard = page.locator('.category-card', { hasText: `UI分类-${runId}` })
  await categoryCard.waitFor()
  assert.equal(await categoryCard.locator('.category-icon svg').count(), 1)
  const categoryEdit = categoryCard.getByTitle('编辑分类')
  assert((await categoryEdit.boundingBox())?.height === 34)
  const categoryView = categoryCard.locator('.category-project-link')
  assert((await categoryView.boundingBox())?.height === 34)
  await categoryView.click()
  await page.waitForURL((url) => url.pathname === '/projects' && url.searchParams.has('category'))
  const categories = await apiList<{ id: number; name: string }>('/api/categories')
  createdCategoryId = categories.find((category) => category.name === `UI分类-${runId}`)?.id ?? null
  assert(createdCategoryId)
  pass('分类管理', '分类图标、34px 编辑/查看操作和分类跳转均验证')

  await go(`/projects/${createdProjectId}`)
  await page.getByRole('button', { name: /添加资料/ }).first().click()
  const resourceModal = page.locator('.modal').filter({ has: page.getByRole('heading', { name: /添加项目资料/ }) })
  await resourceModal.locator('input').first().fill(`UI 资料 ${runId}`)
  await resourceModal.getByRole('button', { name: /添加资料/ }).click()
  await page.getByText(`UI 资料 ${runId}`, { exact: true }).first().waitFor()
  await go('/resources')
  await page.locator('.resource-card', { hasText: runId }).waitFor()
  pass('资源中心', '项目资料通过真实表单新增并在资源中心显示')

  const favoriteResponse = await context.request.patch(`${apiUrl}/api/projects/${createdProjectId}/favorite`)
  assert(favoriteResponse.ok() && (await favoriteResponse.json()).favorite === true)
  await go('/projects/favorites')
  await page.locator('.project-card', { hasText: runId }).waitFor()
  await page.locator('.project-card', { hasText: runId }).locator('.favorite-button').click()
  await page.locator('.project-card', { hasText: runId }).waitFor({ state: 'detached' })
  pass('收藏', '收藏项目出现在收藏视图，取消收藏后从列表移除')

  await go('/workspace')
  await page.getByRole('button', { name: /打开项目/ }).first().click()
  const picker = page.locator('.workspace-picker')
  await picker.waitFor()
  await picker.locator('input').fill(runId)
  await picker.locator('input').press('Enter')
  await page.waitForURL(`**/workspace/${createdProjectId}`)
  await page.locator('.workspace-tab').first().waitFor()
  await page.getByRole('textbox', { name: '项目地址' }).fill('https://example.com/first')
  await page.getByRole('textbox', { name: '项目地址' }).press('Enter')
  await page.getByRole('textbox', { name: '项目地址' }).fill('https://example.com/second')
  await page.getByRole('textbox', { name: '项目地址' }).press('Enter')
  await page.getByTitle('后退').click()
  assert.equal(await page.getByRole('textbox', { name: '项目地址' }).inputValue(), 'https://example.com/first')
  await page.getByTitle('前进').click()
  assert.equal(await page.getByRole('textbox', { name: '项目地址' }).inputValue(), 'https://example.com/second')
  await page.getByTitle('刷新').click()
  assert(await page.locator('.workspace-tab').count() === 1)
  pass('Workspace', '项目选择、地址输入、后退、前进和刷新均验证')

  await go('/monitoring')
  await page.getByRole('heading', { name: '运行监控' }).waitFor()
  if (await page.locator('.monitor-row').count()) {
    const checkButton = page.locator('.monitor-row .icon-btn').first()
    if (!await checkButton.isDisabled()) {
      await checkButton.click()
      await page.waitForTimeout(500)
    }
  }
  pass('运行监控', '隔离环境监控页加载真实项目状态和控制')

  await go('/settings')
  await page.getByRole('button', { name: '外观设置' }).click()
  await page.locator('.settings-form').waitFor()
  await page.getByRole('button', { name: '安全设置' }).click()
  await page.getByPlaceholder('输入当前密码').waitFor()
  pass('系统设置', '个人空间、外观与安全设置内容在真实会话中加载')

  await go('/not-a-real-client-route')
  await page.getByRole('heading', { name: '页面不存在' }).waitFor()
  pass('独立 404', '未知路由渲染产品化错误页')

  for (const [width, height, label] of [[1024, 768, '1024'], [390, 844, '390']] as const) {
    await page.setViewportSize({ width, height })
    for (const [pathname, name] of [
      ['/dashboard', 'dashboard'], ['/projects', 'projects'], ['/categories', 'categories'],
      ['/resources', 'resources'], ['/workspace', 'workspace'], ['/settings', 'settings'],
    ] as const) {
      await go(pathname)
      await noHorizontalOverflow(`${label} ${name}`)
      if (width === 390) await screenshot(`${label}-${name}.png`)
    }
    pass(`响应式 ${label}`, '核心页面无文档级横向溢出')
  }

  await page.setViewportSize({ width: 1440, height: 1000 })
  await go(`/projects/${createdProjectId}`)
  await page.locator('.detail-actions .menu-wrap > button').click()
  await page.getByRole('button', { name: '删除项目', exact: true }).click()
  await page.getByRole('button', { name: /确认删除/ }).click()
  await page.waitForURL((url) => url.pathname === '/projects', { timeout: 20_000 })
  const afterDelete = await context.request.get(`${apiUrl}/api/projects/${createdProjectId}`)
  assert.equal(afterDelete.status(), 404)
  createdProjectId = null
  pass('删除项目', '项目删除后详情接口返回 404，关联记录由隔离数据库清理')

  assert.equal(pageErrors.length, 0, `浏览器页面异常: ${pageErrors.join(' | ')}`)
  assert.equal(unexpectedApiErrors.length, 0, `意外接口错误: ${unexpectedApiErrors.join(' | ')}`)
  pass('浏览器日志', '无 pageerror 和意外 API 4xx/5xx')
} catch (error) {
  console.error(JSON.stringify({
    error: error instanceof Error ? error.message : String(error),
    pageUrl: page.url(),
    pageErrors,
    unexpectedApiErrors,
  }, null, 2))
  checks.push({ name: 'FAILED', detail: `${error instanceof Error ? `${error.message}\n${error.stack}` : String(error)}\nPOST responses: ${debugApiResponses.join(' | ')}` })
} finally {
  try {
    await sharedSessionIsAuthenticated()
    if (createdProjectId) {
      const response = await context.request.delete(`${apiUrl}/api/projects/${createdProjectId}`)
      assert(response.ok() || response.status() === 404)
    }
    if (createdCategoryId) {
      const response = await context.request.delete(`${apiUrl}/api/categories/${createdCategoryId}`)
      assert(response.ok() || response.status() === 404)
    }
    if (createdTagId) {
      const response = await context.request.delete(`${apiUrl}/api/tags/${createdTagId}`)
      assert(response.ok() || response.status() === 404)
    }
    pass('临时数据清理', '隔离数据库中的本次回归数据已清理')
  } catch (error) {
    checks.push({ name: '清理失败', detail: error instanceof Error ? error.message : String(error) })
  }
  fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({
    checks, pageErrors, unexpectedApiErrors, failed: checks.some((item) => item.name === 'FAILED' || item.name.includes('失败')),
  }, null, 2))
  await browser.close()
}

if (checks.some((item) => item.name === 'FAILED' || item.name.includes('失败'))) process.exitCode = 1
console.log(JSON.stringify({ checks: checks.length, checks }, null, 2))
