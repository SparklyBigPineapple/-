import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const output = path.resolve(process.argv[2] ?? 'e2e-final')
const baseUrl = (process.argv[3] ?? 'http://localhost:4177').replace(/\/$/, '')
const account = {
  email: process.env.HUB_ADMIN_EMAIL ?? 'admin@projecthub.local',
  password: process.env.HUB_ADMIN_PASSWORD ?? 'hub123456',
}
const runId = Date.now().toString(36).toUpperCase()
const project = {
  name: `终验项目-${runId}`,
  code: `E2E-${runId}`,
  description: '真实数据库端到端验收项目。',
  updatedDescription: '已验证项目创建、编辑、详情与搜索链路。',
  tag: `端到端-${runId}`,
  secondTag: `端到端第二标签-${runId}`,
  unusedTag: `端到端未使用-${runId}`,
  url: 'https://example.com/',
}
const category = { name: `终验分类-${runId}`, renamed: `终验分类-更新-${runId}` }
const demoCodes = ['CLOUD-NOTE', 'PIXEL-FORGE', 'METRIC-LENS', 'CLI-DECK', 'DOC-PILOT', 'LOCAL-SCOPE']

fs.mkdirSync(output, { recursive: true })

const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
})
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
const anonymousPage = await context.newPage()
const consoleErrors = []
const pageErrors = []
const unexpectedApiErrors = []
const expectedNegativeStatuses = new Set([
  '404 GET /api/projects/987654321',
  '409 POST /api/tags',
  '409 DELETE /api/tags/:id',
])

page.on('console', (message) => {
  if (
    message.type() === 'error'
    && !message.text().includes('the server responded with a status of 404')
    && !message.text().includes('the server responded with a status of 409')
  ) {
    consoleErrors.push(message.text())
  }
})
page.on('pageerror', (error) => pageErrors.push(error.message))
page.on('response', (response) => {
  if (!response.url().startsWith(`${baseUrl}/api/`) || response.status() < 400) return
  const pathname = new URL(response.url()).pathname
  const key = `${response.status()} ${response.request().method()} ${/^\/api\/tags\/\d+$/.test(pathname) ? '/api/tags/:id' : pathname}`
  if (!expectedNegativeStatuses.has(key)) unexpectedApiErrors.push(key)
})

const results = []
let createdProjectId = null
let createdCategoryId = null
let createdResourceId = null
let createdTagIds = []

function pass(name, detail) {
  results.push({ name, detail })
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function isTestRecord(projectCode) {
  return typeof projectCode === 'string' && projectCode.startsWith('E2E-')
}

async function settle() {
  await page.waitForLoadState('networkidle', { timeout: 20_000 })
}

async function screenshot(name, fullPage = true) {
  await page.screenshot({ path: path.join(output, name), fullPage })
}

async function go(pathname) {
  await page.goto(`${baseUrl}${pathname}`, { waitUntil: 'domcontentloaded' })
  await settle()
}

async function expectNoHorizontalOverflow(label) {
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }))
  assert(overflow.document <= 1 && overflow.body <= 1, `${label} 存在横向溢出: ${JSON.stringify(overflow)}`)
}

async function expectNoVisibleOverlap(label) {
  const evaluation = await page.evaluate(() => {
    const selectors = [
      '.page-heading', '.surface', '.category-card', '.resource-card', '.project-card',
      '.workspace-tab', '.addressbar', '.picker-content > button',
    ]
    const elements = [...document.querySelectorAll(selectors.join(','))]
      .filter((node) => {
        const style = getComputedStyle(node)
        const rect = node.getBoundingClientRect()
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
      })
    const overlaps = []
    const textOverflows = []
    for (const element of elements) {
      if (!element.matches('.category-card, .resource-card, .project-card, .workspace-tab, .picker-content > button')) continue
      const ancestors = new Set()
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) ancestors.add(ancestor)
      for (const node of element.querySelectorAll('*')) {
        if (ancestors.has(node) || !node.textContent?.trim()) continue
        if (![...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())) continue
        if (node.closest('.project-card-actions, .resource-card-actions, .category-menu-actions')) continue
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        if (node.scrollWidth > node.clientWidth + 1 && style.overflowX !== 'visible') {
          textOverflows.push(`${node.tagName}.${node.className} (${node.textContent.trim().slice(0, 40)})`)
        }
      }
    }
    for (let i = 0; i < elements.length; i++) {
      for (let j = i + 1; j < elements.length; j++) {
        const first = elements[i]
        const second = elements[j]
        if (first.contains(second) || second.contains(first)) continue
        const rectA = first.getBoundingClientRect()
        const rectB = second.getBoundingClientRect()
        const width = Math.min(rectA.right, rectB.right) - Math.max(rectA.left, rectB.left)
        const height = Math.min(rectA.bottom, rectB.bottom) - Math.max(rectA.top, rectB.top)
        if (width > 2 && height > 2) {
          overlaps.push(`${first.className} / ${second.className}`)
        }
      }
    }
    return { overlaps, textOverflows }
  })
  assert(!evaluation.overlaps.length, `${label} 存在可见元素重叠: ${evaluation.overlaps.slice(0, 5).join(', ')}`)
  assert(!evaluation.textOverflows.length, `${label} 存在文本溢出: ${evaluation.textOverflows.slice(0, 5).join(', ')}`)
}

async function login() {
  await go('/login')
  await page.locator('.login-submit').waitFor()
  await page.locator('input[type="email"]').fill(account.email)
  await page.locator('input[autocomplete="current-password"]').fill(account.password)
  await page.locator('.login-submit').click()
  await page.waitForURL('**/dashboard', { timeout: 15_000 })
  await settle()
  pass('登录', '登录成功后进入工作台')
}

async function cleanup() {
  if (createdResourceId) {
    const response = await context.request.delete(`${baseUrl}/api/resources/${createdResourceId}`).catch(() => null)
    if (response?.ok() || response?.status() === 404) createdResourceId = null
  }
  if (createdProjectId) {
    const response = await context.request.delete(`${baseUrl}/api/projects/${createdProjectId}`).catch(() => null)
    if (response?.ok() || response?.status() === 404) createdProjectId = null
  }
  if (createdCategoryId) {
    const response = await context.request.delete(`${baseUrl}/api/categories/${createdCategoryId}`).catch(() => null)
    if (response?.ok() || response?.status() === 404) createdCategoryId = null
  }
  for (const id of createdTagIds) {
    const response = await context.request.delete(`${baseUrl}/api/tags/${id}`).catch(() => null)
    if (response?.ok() || response?.status() === 404) {
      createdTagIds = createdTagIds.filter((tagId) => tagId !== id)
    }
  }
}

async function reconcileTestRecords() {
  const projectsResponse = await context.request.get(`${baseUrl}/api/projects`)
  assert(projectsResponse.ok(), '清理前读取项目列表失败')
  const archivedResponse = await context.request.get(`${baseUrl}/api/projects?archive=true`)
  assert(archivedResponse.ok(), '清理前读取归档项目列表失败')
  const categoriesResponse = await context.request.get(`${baseUrl}/api/categories`)
  assert(categoriesResponse.ok(), '清理前读取分类列表失败')
  const tagsResponse = await context.request.get(`${baseUrl}/api/tags`)
  assert(tagsResponse.ok(), '清理前读取标签列表失败')
  const projects = [...await projectsResponse.json(), ...await archivedResponse.json()]
  const categories = await categoriesResponse.json()
  const tags = await tagsResponse.json()

  for (const item of projects.filter((candidate) => isTestRecord(candidate.project_code))) {
    const response = await context.request.delete(`${baseUrl}/api/projects/${item.id}`)
    assert(response.ok() || response.status() === 404, `未清理测试项目 ${item.project_code}: ${response.status()}`)
  }
  const categoryIds = new Set(projects.filter((candidate) => isTestRecord(candidate.project_code)).map((candidate) => candidate.category_id))
  for (const item of categories.filter((candidate) => categoryIds.has(candidate.id) || candidate.name.startsWith('终验分类-'))) {
    const response = await context.request.delete(`${baseUrl}/api/categories/${item.id}`)
    assert(response.ok() || response.status() === 404, `未清理测试分类 ${item.name}: ${response.status()}`)
  }
  for (const item of tags.filter((candidate) => candidate.name.includes(runId) && candidate.name.startsWith('端到端'))) {
    const response = await context.request.delete(`${baseUrl}/api/tags/${item.id}`)
    assert(response.ok() || response.status() === 404, `未清理测试标签 ${item.name}: ${response.status()}`)
  }
  createdProjectId = null
  createdResourceId = null
  createdCategoryId = null
  createdTagIds = []
}

try {
  await context.clearCookies()
  await anonymousPage.goto(`${baseUrl}/projects`, { waitUntil: 'domcontentloaded' })
  await anonymousPage.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
  assert(anonymousPage.url().includes('redirect=/projects'), '匿名访问保护页面未保留原始跳转路径')
  await anonymousPage.locator('.login-submit').waitFor()
  pass('路由与认证守卫', '匿名访问 /projects 被重定向到登录页且携带原始路径')
  await anonymousPage.close()

  const anonymousMe = await context.request.get(`${baseUrl}/api/auth/me`)
  assert(anonymousMe.status() === 204, `匿名 /api/auth/me 期望 204，实际 ${anonymousMe.status()}`)
  const anonymousApi = await context.request.get(`${baseUrl}/api/dashboard`)
  assert(anonymousApi.status() === 401, `匿名 /api/dashboard 期望 401，实际 ${anonymousApi.status()}`)
  pass('受保护 API', '匿名用户无法读取会话数据或 Dashboard 数据')

  await login()
  const initialProjectsCheck = await context.request.get(`${baseUrl}/api/projects`)
  assert(initialProjectsCheck.ok(), '登录后读取项目列表失败')
  const initialProjects = await initialProjectsCheck.json()
  const actualCodes = new Set(initialProjects.map((item) => item.project_code))
  assert(actualCodes.has('ECMS'), 'ECMS 项目缺失')
  for (const code of demoCodes) {
    assert(!actualCodes.has(code), `演示项目仍存在: ${code}`)
  }
  pass('真实项目保护', '仅保留 ECMS，6 个演示项目均已移除')

  await page.locator('.stat-card').first().waitFor()
  assert(await page.locator('.stat-card').count() >= 4, 'Dashboard 统计卡片不完整')
  await screenshot('01-dashboard.png')

  // Command palette keyboard path.
  await page.keyboard.press('Control+K')
  const commandInput = page.locator('.command-search input')
  await commandInput.waitFor()
  await commandInput.fill('不存在的项目 987654321')
  await page.getByText('没有匹配的页面或操作', { exact: true }).waitFor()
  await commandInput.press('Escape')
  await page.locator('.command-palette').waitFor({ state: 'hidden' })
  pass('全局命令面板', 'Ctrl+K 打开、实时筛选、空状态与 Esc 关闭均已验证')

  // Category create and edit.
  await go('/categories')
  await page.getByRole('button', { name: '新建分类' }).first().click()
  await page.getByPlaceholder('例如：客户端应用').fill(category.name)
  await page.getByRole('button', { name: '保存分类' }).click()
  const categoryCard = page.locator('.category-card', { hasText: category.name })
  await categoryCard.waitFor()
  const categoriesAfterCreate = await (await context.request.get(`${baseUrl}/api/categories`)).json()
  createdCategoryId = categoriesAfterCreate.find((item) => item.name === category.name)?.id
  assert(createdCategoryId, '新建分类未写入数据库')
  await categoryCard.locator('.category-menu-actions button').first().click()
  await page.getByPlaceholder('例如：客户端应用').fill(category.renamed)
  await page.getByRole('button', { name: '保存分类' }).click()
  await page.locator('.category-card', { hasText: category.renamed }).waitFor()
  const categoryCards = page.locator('.category-card')
  for (let i = 0; i < await categoryCards.count(); i++) {
    assert(await categoryCards.nth(i).locator('.category-icon svg').count() === 1, '分类卡片缺少图标')
  }
  pass('项目分类', '新增和编辑经真实 API 写入 SQLite，分类卡片均正确渲染图标')

  // Tag management: create, normalized duplicate guard, edit, search, usage, and delete.
  await go('/tags')
  await page.getByRole('button', { name: '新建标签' }).first().click()
  const tagModal = page.locator('.modal').filter({ has: page.getByRole('heading', { name: '新建标签' }) })
  await tagModal.getByTestId('tag-name').fill(project.tag)
  await tagModal.getByLabel('#0f8b75').click()
  await tagModal.getByTestId('tag-description').fill('真实标签端到端验收')
  await tagModal.getByRole('button', { name: '保存标签' }).click()
  await page.locator('.tag-management-row', { hasText: project.tag }).waitFor()
  const tagsAfterCreate = await (await context.request.get(`${baseUrl}/api/tags`)).json()
  const createdTag = tagsAfterCreate.find((item) => item.name === project.tag)
  assert(createdTag, '新建标签未写入数据库')
  createdTagIds.push(createdTag.id)
  assert(createdTag.project_count === 0, '新标签使用数量不为零')

  await page.getByRole('button', { name: '新建标签' }).first().click()
  await tagModal.getByTestId('tag-name').fill(` ${project.tag.toUpperCase()} `)
  await tagModal.getByRole('button', { name: '保存标签' }).click()
  await page.locator('.toast-error').getByText('标签名称已存在', { exact: true }).waitFor()
  await tagModal.getByRole('button', { name: '取消' }).click()

  await page.locator('.tag-management-row', { hasText: project.tag }).getByTitle('编辑标签').click()
  const editTagModal = page.locator('.modal').filter({ has: page.getByRole('heading', { name: '编辑标签' }) })
  await editTagModal.getByTestId('tag-description').fill('已更新的真实标签描述')
  await editTagModal.getByLabel('#cf6c25').click()
  await editTagModal.getByRole('button', { name: '保存标签' }).click()
  await page.getByText('已更新的真实标签描述', { exact: true }).waitFor()
  const tagSearchResponse = page.waitForResponse((response) =>
    response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/tags'
    && new URL(response.url()).searchParams.has('q')
    && response.ok()
  )
  await page.getByLabel('搜索标签').fill(project.tag)
  await tagSearchResponse
  await page.locator('.tag-management-row', { hasText: project.tag }).waitFor()
  assert(await page.locator('.tag-management-row').count() === 1, '标签搜索未返回唯一匹配项')
  pass('标签管理', '创建、大小写归一化去重、颜色与描述编辑、搜索和使用数量均经真实 API 验证')

  // Project create with category and normalized tag association.
  await go('/projects/create')
  await page.locator('input[placeholder="例如：云端笔记"]').fill(project.name)
  await page.locator('input[placeholder="例如：云端笔记"]').blur()
  await page.locator('input[placeholder="CLOUD-NOTE"]').fill(project.code)
  await page.locator('textarea').fill(project.description)
  await page.locator('select').first().selectOption(String(createdCategoryId))
  const techInput = page.locator('input[placeholder="输入后按 Enter 添加"]').first()
  await techInput.fill('Vue 3')
  await techInput.press('Enter')
  await page.getByRole('button', { name: new RegExp(`^${project.tag}`) }).click()
  await page.getByLabel('新建标签').fill(project.secondTag)
  await page.getByLabel('新建标签').press('Enter')
  await page.getByRole('button', { name: new RegExp(`^${project.secondTag}`) }).waitFor()
  const tagsAfterInlineCreate = await (await context.request.get(`${baseUrl}/api/tags`)).json()
  const secondTag = tagsAfterInlineCreate.find((item) => item.name === project.secondTag)
  assert(secondTag, '项目表单内新建标签未写入数据库')
  createdTagIds.push(secondTag.id)
  await page.locator('input[placeholder="http://localhost:3000 或 https://project.example.com"]').fill(project.url)
  await page.getByRole('button', { name: '创建项目', exact: true }).click()
  await page.waitForURL((url) => /^\/projects\/\d+$/.test(url.pathname), { timeout: 20_000 })
  await settle()
  createdProjectId = Number(new URL(page.url()).pathname.split('/').pop())
  assert(createdProjectId, '创建项目后未获得真实数据库 ID')
  await page.getByText(project.description, { exact: true }).first().waitFor()
  pass('项目管理创建', `项目经真实 API 创建，数据库 ID=${createdProjectId}`)

  // Edit, then verify persisted data through both page and API.
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.waitForURL('**/edit')
  await page.getByPlaceholder('用一两句话说明项目的用途与亮点。').fill(project.updatedDescription)
  await page.getByRole('button', { name: '保存修改' }).click()
  await page.waitForURL((url) => /^\/projects\/\d+$/.test(url.pathname), { timeout: 20_000 })
  await settle()
  const updatedProjectResponse = await context.request.get(`${baseUrl}/api/projects/${createdProjectId}`)
  assert(updatedProjectResponse.ok(), '编辑后读取项目详情失败')
  const updatedProject = await updatedProjectResponse.json()
  assert(updatedProject.description === project.updatedDescription, '项目编辑未持久化到数据库')
  assert(updatedProject.category_id === createdCategoryId, '项目分类关联未保存')
  assert(updatedProject.tags.includes(project.tag), '项目标签未保存')
  assert(updatedProject.tags.includes(project.secondTag), '第二个项目标签未保存')
  assert(updatedProject.tag_details.every((item) => /^#[0-9a-f]{6}$/i.test(item.color)), '项目标签颜色无效')
  const associatedTags = await (await context.request.get(`${baseUrl}/api/projects/${createdProjectId}/tags`)).json()
  assert(associatedTags.length === 2, '专用项目标签接口未返回两条关联')
  const usedTag = await (await context.request.get(`${baseUrl}/api/tags/${createdTag.id}`)).json()
  assert(usedTag.project_count === 1, '标签真实使用数量未更新')
  await screenshot('02-project-detail.png')
  pass('项目详情与编辑', '详情、分类、标签、地址和描述均从真实数据库读取')

  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.waitForURL('**/edit')
  await page.getByLabel(`取消标签 ${project.secondTag}`).click()
  await page.getByRole('button', { name: '保存修改' }).click()
  await page.waitForURL((url) => /^\/projects\/\d+$/.test(url.pathname), { timeout: 20_000 })
  await settle()
  const detachedProject = await (await context.request.get(`${baseUrl}/api/projects/${createdProjectId}`)).json()
  assert(detachedProject.tags.length === 1 && detachedProject.tags[0] === project.tag, '项目表单解除标签关联未持久化')
  const detachedInlineTags = await (await context.request.get(`${baseUrl}/api/projects/${createdProjectId}/tags`)).json()
  assert(detachedInlineTags.length === 1 && detachedInlineTags[0].id === createdTag.id, '解除的标签仍存在于 project_tags 关联表')

  const reattached = await context.request.put(`${baseUrl}/api/projects/${createdProjectId}/tags`, {
    data: { tag_ids: [createdTag.id, secondTag.id] },
  })
  assert(reattached.ok() && (await reattached.json()).length === 2, '专用项目标签接口无法重新关联标签')
  pass('项目标签关联', '表单解除标签及专用 PUT 接口重建关联均已写入 SQLite，兼容 JSON 字段同步')

  // Search, category filtering, and multi-tag AND filtering.
  await go(`/projects?search=${encodeURIComponent(project.tag)}`)
  await page.locator('.project-card, .project-table-row, .compact-row').first().waitFor()
  assert(await page.locator(`.project-card:has-text("${project.name}"), .project-table-row:has-text("${project.name}"), .compact-row:has-text("${project.name}")`).count() === 1, '标签搜索未准确返回临时项目')
  await go(`/projects?category=${createdCategoryId}`)
  await page.locator('.project-card, .project-table-row, .compact-row').first().waitFor()
  assert(await page.locator(`.project-card:has-text("${project.name}"), .project-table-row:has-text("${project.name}"), .compact-row:has-text("${project.name}")`).count() === 1, '分类筛选未准确返回临时项目')
  await go(`/projects?tags=${createdTag.id},${secondTag.id}`)
  await page.locator('.project-card, .project-table-row, .compact-row').first().waitFor()
  assert(await page.locator('.project-card, .project-table-row, .compact-row').count() === 1, '多标签 AND 筛选未准确返回唯一临时项目')
  assert(await page.locator(`.project-card:has-text("${project.name}"), .project-table-row:has-text("${project.name}"), .compact-row:has-text("${project.name}")`).count() === 1, '多标签 AND 筛选未包含临时项目')
  await go(`/projects?tags=${createdTag.id},${createdTag.id}`)
  await page.locator('.project-card, .project-table-row, .compact-row').first().waitFor()
  assert(await page.locator(`.project-card:has-text("${project.name}"), .project-table-row:has-text("${project.name}"), .compact-row:has-text("${project.name}")`).count() === 1, '重复标签筛选参数未正确去重')
  pass('项目搜索与筛选', '标签搜索、分类筛选、多标签 AND 组合及重复参数去重均返回正确的真实项目')

  // Favorite and unfavorite.
  const favoriteResponse = await context.request.patch(`${baseUrl}/api/projects/${createdProjectId}/favorite`)
  assert(favoriteResponse.ok() && (await favoriteResponse.json()).favorite === true, '收藏项目失败')
  await go('/projects/favorites')
  await page.getByText(project.name, { exact: true }).first().waitFor()
  const unfavoriteResponse = await context.request.patch(`${baseUrl}/api/projects/${createdProjectId}/favorite`)
  assert(unfavoriteResponse.ok() && (await unfavoriteResponse.json()).favorite === false, '取消收藏失败')
  await go('/projects/favorites')
  await page.waitForLoadState('networkidle')
  assert(await page.getByText(project.name, { exact: true }).count() === 0, '取消收藏后仍出现在收藏列表')
  pass('收藏与取消收藏', '收藏列表实时反映数据库中的收藏状态')

  // Used tags are guarded; unused tags can be deleted.
  await go('/tags')
  await page.locator('.tag-management-row', { hasText: project.tag }).getByTitle('删除标签').click()
  const usedTagDeleteModal = page.locator('.modal').filter({ has: page.getByRole('heading', { name: `删除「${project.tag}」？` }) })
  await usedTagDeleteModal.waitFor()
  assert(await usedTagDeleteModal.getByRole('button', { name: '删除标签' }).count() === 0, '已使用标签仍提供直接删除按钮')
  await usedTagDeleteModal.getByRole('button', { name: /查看关联项目/ }).click()
  await page.waitForURL((url) => url.pathname === '/projects' && url.searchParams.get('tags') === String(createdTag.id))
  const usedTagDeleteResponse = await context.request.delete(`${baseUrl}/api/tags/${createdTag.id}`)
  assert(usedTagDeleteResponse.status() === 409, `后端未阻止删除使用中的标签: ${usedTagDeleteResponse.status()}`)

  await go('/tags')
  await page.getByRole('button', { name: '新建标签' }).first().click()
  await page.locator('.modal').getByTestId('tag-name').fill(project.unusedTag)
  await page.locator('.modal').getByRole('button', { name: '保存标签' }).click()
  const tagsWithUnused = await (await context.request.get(`${baseUrl}/api/tags`)).json()
  const unusedTag = tagsWithUnused.find((item) => item.name === project.unusedTag)
  assert(unusedTag, '未使用标签未创建')
  createdTagIds.push(unusedTag.id)
  const unusedTagRow = page.locator('.tag-management-row', { hasText: project.unusedTag })
  await unusedTagRow.getByTitle('删除标签').click()
  const unusedDeleteModal = page.locator('.modal').filter({ has: page.getByRole('heading', { name: `删除「${project.unusedTag}」？` }) })
  await unusedDeleteModal.getByRole('button', { name: '删除标签' }).click()
  await page.getByText('标签已删除', { exact: true }).waitFor()
  const afterUnusedDelete = await context.request.get(`${baseUrl}/api/tags/${unusedTag.id}`)
  assert(afterUnusedDelete.status() === 404, '未使用标签删除后仍能通过 API 读取')
  createdTagIds = createdTagIds.filter((id) => id !== unusedTag.id)
  pass('标签删除保护', '使用中标签前后端都拒绝删除并可跳转关联项目，未使用标签可真实删除')

  // Dedicated association API removal and legacy JSON compatibility.
  const secondTagBeforeDetach = await (await context.request.get(`${baseUrl}/api/tags/${secondTag.id}`)).json()
  assert(secondTagBeforeDetach.project_count === 1, '断开关联前标签用量不正确')
  const detachSingle = await context.request.put(`${baseUrl}/api/projects/${createdProjectId}/tags`, {
    data: { tag_ids: [createdTag.id] },
  })
  assert(detachSingle.ok(), '专用项目标签接口断开关联失败')
  const detachedSecondTag = await (await context.request.get(`${baseUrl}/api/tags/${secondTag.id}`)).json()
  assert(detachedSecondTag.project_count === 0, '断开关联后标签用量未更新')
  const afterDetachProject = await (await context.request.get(`${baseUrl}/api/projects/${createdProjectId}`)).json()
  assert(afterDetachProject.tags.length === 1, '断开关联后项目标签不正确')
  pass('项目标签解除', '专用标签关联接口可移除单个关联，真实用量与项目兼容标签字段同步更新')

  // Project resource create, edit, and delete via UI.
  await go(`/projects/${createdProjectId}`)
  await page.getByRole('button', { name: /添加资料/ }).first().click()
  const resourceTitle = `验收资料-${runId}`
  const resourceModal = page.locator('.modal').filter({ has: page.getByRole('heading', { name: /添加项目资料/ }) })
  await resourceModal.locator('input').first().fill(resourceTitle)
  await resourceModal.getByRole('button', { name: /添加资料/ }).click()
  await page.getByText(resourceTitle, { exact: true }).first().waitFor()
  const resourcesAfterCreate = await (await context.request.get(`${baseUrl}/api/resources`)).json()
  createdResourceId = resourcesAfterCreate.find((item) => item.title === resourceTitle && item.project_id === createdProjectId)?.id
  assert(createdResourceId, '项目资料未写入数据库')
  await go('/resources')
  const resourceCard = page.locator('.resource-card', { hasText: resourceTitle })
  await resourceCard.waitFor()
  await resourceCard.getByTitle('编辑资料').click()
  const editedResourceTitle = `${resourceTitle}-已编辑`
  await page.locator('.modal input').first().fill(editedResourceTitle)
  await page.locator('.modal').getByRole('button', { name: '保存资料' }).click()
  await page.locator('.resource-card', { hasText: editedResourceTitle }).waitFor()
  const editedResourceResponse = await context.request.get(`${baseUrl}/api/resources`)
  const editedResources = await editedResourceResponse.json()
  assert(editedResources.some((item) => item.id === createdResourceId && item.title === editedResourceTitle), '资料编辑未持久化')
  await page.locator('.resource-card', { hasText: editedResourceTitle }).getByTitle('删除资料').click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await page.getByText('资料已删除', { exact: true }).waitFor()
  createdResourceId = null
  pass('资源中心', '项目资料新增、编辑、删除和关联项目全部通过真实数据库验证')

  // Workspace keyboard picker, address, tabs, refresh, back/forward, new tab.
  await go('/workspace')
  await page.getByRole('button', { name: /打开项目/ }).first().click()
  const picker = page.locator('.workspace-picker')
  await picker.waitFor()
  const pickerInput = picker.locator('input')
  await pickerInput.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: /打开项目/ }).first().click()
  await pickerInput.fill(project.name)
  await pickerInput.press('ArrowDown')
  await pickerInput.press('Enter')
  await page.locator('.workspace-tab').first().waitFor()
  await page.waitForURL(`**/workspace/${createdProjectId}`, { timeout: 15_000 })
  const address = page.getByRole('textbox', { name: '项目地址' })
  assert(await address.inputValue() === project.url, 'Workspace 地址栏未使用项目真实地址')
  const firstPath = `/verified-address?step=first`
  const firstUrl = new URL(firstPath, project.url).href
  await address.fill(firstUrl)
  await address.press('Enter')
  const secondPath = `/verified-address?step=second`
  const secondUrl = new URL(secondPath, project.url).href
  await address.fill(secondUrl)
  await address.press('Enter')
  await page.getByTitle('后退').click()
  assert(await address.inputValue() === firstUrl, 'Workspace 后退未回到上一地址')
  await page.getByTitle('前进').click()
  assert(await address.inputValue() === secondUrl, 'Workspace 前进未回到下一地址')
  await page.getByTitle('刷新').click()
  await page.getByTitle('打开项目').click()
  await pickerInput.fill('ECMS')
  await pickerInput.press('Enter')
  await page.locator('.workspace-tab').nth(1).waitFor()
  await page.locator('.workspace-tab').nth(1).click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settle()
  assert(await page.locator('.workspace-tab').count() === 1, '刷新 Workspace 后产生了意外标签状态')
  const ecmsUrl = await page.getByRole('textbox', { name: '项目地址' }).inputValue()
  assert(ecmsUrl.startsWith('http://127.0.0.1:8080'), '刷新后未按深链恢复当前项目')
  const popupPromise = page.waitForEvent('popup', { timeout: 10_000 })
  const [popup] = await Promise.all([
    popupPromise,
    page.getByTitle('新窗口打开').first().click(),
  ])
  assert(popup !== page, '未创建新的浏览器窗口')
  await popup.close()
  await screenshot('03-workspace.png')
  pass('Workspace', '键盘选择、地址栏、后退/前进、刷新、标签切换、路由深链与新窗口均验证')

  // Router catch-all and nonexistent project empty state.
  await go('/not-a-real-client-route')
  await page.getByRole('heading', { name: '页面不存在' }).waitFor()
  assert(new URL(page.url()).pathname === '/not-a-real-client-route', '未知路由被意外重定向')
  await go('/projects/987654321')
  await page.getByText('项目不存在', { exact: false }).first().waitFor()
  assert(!page.url().includes('/login'), '不存在的项目被错误地视为未登录')
  pass('路由与空状态', '未知路由渲染独立 404 页面；不存在项目显示明确空状态')

  // Settings persistence.
  await go('/settings')
  await page.getByRole('button', { name: '外观设置' }).click()
  const compactSwitch = page.locator('.switch').first()
  const initialCompact = await compactSwitch.isChecked()
  if (initialCompact) await compactSwitch.uncheck()
  else await compactSwitch.check()
  await page.getByRole('button', { name: /保存设置/ }).click()
  await page.getByText('设置已保存', { exact: true }).waitFor()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settle()
  const preferencesResponse = await context.request.get(`${baseUrl}/api/auth/me`)
  assert(preferencesResponse.ok(), '读取用户偏好失败')
  assert((await preferencesResponse.json()).preferences.compact === !initialCompact, '偏好未持久化')
  await go('/settings')
  await page.getByRole('button', { name: '外观设置' }).click()
  if (await page.locator('.switch').first().isChecked()) await page.locator('.switch').first().uncheck()
  else await page.locator('.switch').first().check()
  await page.getByRole('button', { name: /保存设置/ }).click()
  await page.getByText('设置已保存', { exact: true }).waitFor()
  pass('系统设置', '嵌套表单字段修正为浏览器可访问标签；个人紧凑偏好刷新后保持，测试结束恢复原值')

  // Exercise real health-check history without changing the retained project data.
  await go('/monitoring')
  const monitoring = await (await context.request.get(`${baseUrl}/api/monitoring`)).json()
  const historyBeforeCheck = monitoring.history.length
  const ecmsProject = monitoring.projects.find((item) => item.project_code === 'ECMS')
  assert(ecmsProject, '监控页缺少 ECMS 项目')
  const checkResponse = await context.request.post(`${baseUrl}/api/projects/${ecmsProject.id}/check`)
  assert(checkResponse.ok(), `健康检查接口失败: ${checkResponse.status()}`)
  const checkResult = await checkResponse.json()
  assert.equal(checkResult.status, 'RUNNING', `ECMS 健康检查应为 RUNNING，实际为 ${checkResult.status}`)
  const monitoringAfter = await (await context.request.get(`${baseUrl}/api/monitoring`)).json()
  assert(monitoringAfter.history.length === historyBeforeCheck + 1, '健康检查记录未写入历史')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await settle()
  await screenshot('04-monitoring.png')
  pass('运行监控', `真实健康检查返回 ${checkResult.status}，检查记录写入 SQLite，ECMS 项目未被删除`)

  // Archive hides project from normal lists and Dashboard recent.
  await context.request.post(`${baseUrl}/api/projects/${createdProjectId}/open`)
  await context.request.patch(`${baseUrl}/api/projects/${createdProjectId}/archive`)
  const activeProjects = await (await context.request.get(`${baseUrl}/api/projects`)).json()
  const archivedProjects = await (await context.request.get(`${baseUrl}/api/projects?archive=true`)).json()
  const dashboard = await (await context.request.get(`${baseUrl}/api/dashboard`)).json()
  assert(!activeProjects.some((item) => item.id === createdProjectId), '归档项目仍出现在普通列表')
  assert(archivedProjects.some((item) => item.id === createdProjectId), '归档项目未出现在归档列表')
  assert(!dashboard.recent.some((item) => item.id === createdProjectId), '归档项目仍出现在 Dashboard 最近访问')
  await context.request.patch(`${baseUrl}/api/projects/${createdProjectId}/archive`)
  pass('归档与最近访问', '归档后从普通列表和最近访问中排除，取消归档后恢复')

  // Mobile views and navigation.
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [pathname, label] of [
    ['/dashboard', 'dashboard'],
    ['/projects', 'projects'],
    [`/projects/${createdProjectId}`, 'detail'],
    ['/tags', 'tags'],
    ['/resources', 'resources'],
    ['/settings', 'settings'],
  ]) {
    await go(pathname)
    await expectNoHorizontalOverflow(`移动端 ${label}`)
    await expectNoVisibleOverlap(`移动端 ${label}`)
    await screenshot(`04-mobile-${label}.png`)
  }
  await go('/dashboard')
  await page.locator('.mobile-menu').click()
  const sidebar = page.locator('.sidebar.mobile-open')
  await sidebar.waitFor()
  await page.waitForTimeout(300)
  const box = await sidebar.boundingBox()
  const viewport = page.viewportSize()
  assert(box && viewport && box.x >= 0 && box.y >= 0 && box.x < viewport.width, `移动端侧边栏超出屏幕: ${JSON.stringify(box)}`)
  await screenshot('05-mobile-nav.png', false)
  pass('响应式布局', '390x844 下核心页面无横向溢出或块级元素重叠，移动导航可打开')
  await page.setViewportSize({ width: 1440, height: 1000 })

  const logoutResponse = await context.request.post(`${baseUrl}/api/auth/logout`)
  assert(logoutResponse.status() === 204, '退出登录 API 失败')
  const afterLogout = await context.request.get(`${baseUrl}/api/dashboard`)
  assert(afterLogout.status() === 401, '退出登录后仍可访问受保护 API')
  await go('/projects')
  await page.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
  pass('退出登录与权限', '退出后 Cookie 会话失效，受保护 API 返回 401，页面回到登录页')

  assert(!pageErrors.length, `浏览器页面异常: ${pageErrors.join(' | ')}`)
  assert(!consoleErrors.length, `浏览器控制台错误: ${consoleErrors.join(' | ')}`)
  assert(!unexpectedApiErrors.length, `意外 API 错误: ${unexpectedApiErrors.join(' | ')}`)
  pass('浏览器日志', '测试过程中无 pageerror、console error 或意外 API 4xx/5xx')
} finally {
  try {
    const sessionResponse = await context.request.get(`${baseUrl}/api/auth/me`)
    if (sessionResponse.status() !== 200) {
      await login()
    }
    await reconcileTestRecords()
  } catch (error) {
    results.push({ name: '失败后临时数据清理', error: error instanceof Error ? error.message : String(error) })
  }
  try {
    const sessionResponse = await context.request.get(`${baseUrl}/api/auth/me`)
    if (sessionResponse.status() !== 200) {
      await login()
    }
    const persistedProjects = [
      ...await (await context.request.get(`${baseUrl}/api/projects`)).json(),
      ...await (await context.request.get(`${baseUrl}/api/projects?archive=true`)).json(),
    ]
    const persistedCategories = await (await context.request.get(`${baseUrl}/api/categories`)).json()
    const persistedTags = await (await context.request.get(`${baseUrl}/api/tags`)).json()
    assert(!persistedProjects.some((item) => isTestRecord(item.project_code)), '测试项目仍在数据库中')
    assert(!persistedCategories.some((item) => item.name.startsWith('终验分类-')), '测试分类仍在数据库中')
    assert(!persistedTags.some((item) => item.name.includes(runId)), '测试标签仍在数据库中')
    pass('临时数据清理', '按本验收脚本专属前缀删除并回读核验，无测试项目或分类残留')
  } catch (error) {
    results.push({ name: '临时数据清理', error: error instanceof Error ? error.message : String(error) })
  } finally {
    if (results.some((item) => item.name === '临时数据清理' && item.error)) process.exitCode = 1
  }
  fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({
    results,
    consoleErrors,
    pageErrors,
    unexpectedApiErrors,
    createdProjectId,
    createdCategoryId,
  }, null, 2))
  await browser.close()
}

console.log(JSON.stringify({ checks: results.length, results }, null, 2))
