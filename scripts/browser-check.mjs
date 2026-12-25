import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const output = process.argv[2] ?? 'browser-check'
const baseUrl = process.argv[3] ?? 'http://localhost:5173'
fs.mkdirSync(output, { recursive: true })
const uniqueSuffix = Date.now()
const projectName = `验收测试项目-${uniqueSuffix}`

const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
})
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []
const failures = []
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})
page.on('pageerror', (error) => errors.push(error.message))
page.on('response', (response) => {
  if (response.url().startsWith(`${baseUrl}/api/`) && response.status() >= 400) {
    failures.push(`${response.status()} ${response.request().method()} ${response.url()}`)
  }
})

const screenshot = (name) => page.screenshot({ path: path.join(output, name), fullPage: true })
const waitForApi = () => page.waitForLoadState('networkidle', { timeout: 15_000 })

await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' })
await page.locator('.login-submit').waitFor()
await screenshot('login.png')
await page.locator('.login-submit').click()
await page.waitForURL('**/dashboard', { timeout: 15_000 })
await waitForApi()
await screenshot('dashboard.png')

const stats = await page.locator('.stat-card').count()
const cards = await page.locator('.project-card').count()

await page.goto(`${baseUrl}/projects`, { waitUntil: 'networkidle' })
await page.locator('.project-card, .project-table-row, .compact-row').first().waitFor()
const projects = await page.locator('.project-card').count()
await screenshot('projects.png')

await page.goto(`${baseUrl}/projects/create`, { waitUntil: 'networkidle' })
await page.locator('input[placeholder="例如：云端笔记"]').fill(projectName)
await page.locator('input[placeholder="例如：云端笔记"]').blur()
const generatedCode = await page.locator('input[placeholder="CLOUD-NOTE"]').inputValue()
if (!/^(?=.*[A-Z0-9])[A-Z0-9-]{2,64}$/.test(generatedCode)) {
  throw new Error(`Generated project code is invalid: ${generatedCode}`)
}
await page.locator('input[placeholder="CLOUD-NOTE"]').fill(`CHECK-${uniqueSuffix}`)
await page.locator('textarea').fill('验证真实项目创建、编辑与持久化链路。')
await page.locator('input[placeholder="输入后按 Enter 添加"]').first().fill('Vue 3')
await page.locator('input[placeholder="输入后按 Enter 添加"]').first().press('Enter')
await page.locator('input[placeholder="http://localhost:3000 或 https://project.example.com"]').fill('http://127.0.0.1:5173/')
await page.locator('button[type="submit"], .form-footer .primary-btn').filter({ hasText: '创建项目' }).click()
await page.waitForURL((url) => /\/projects\/\d+$/.test(url.pathname), { timeout: 15_000 })
await waitForApi()
const createdId = Number(page.url().split('/').pop())
await page.locator('.project-detail-page').waitFor({ timeout: 15_000 })
await page.locator('.project-long-description').waitFor({ timeout: 15_000 })
await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
await screenshot('detail.png')

await page.getByRole('button', { name: '编辑', exact: true }).click()
await page.waitForURL('**/edit')
const updatedDescription = '已验证项目创建、编辑、保存与详情展示。'
await page.getByPlaceholder('用一两句话说明项目的用途与亮点。').fill(updatedDescription)
await page.getByRole('button', { name: '保存修改' }).click()
await page.locator('.project-detail-page').waitFor({ timeout: 15_000 })
await page.locator('.project-long-description').waitFor({ timeout: 15_000 })
await waitForApi()
await page.getByText(updatedDescription, { exact: true }).first().waitFor()
if (await page.getByText(updatedDescription, { exact: true }).count() !== 2) {
  throw new Error('Project edit was not persisted')
}

await page.goto(`${baseUrl}/projects?search=${encodeURIComponent(projectName)}`, { waitUntil: 'networkidle' })
await page.locator('.project-card, .project-table-row, .compact-row').first().waitFor()
if (await page.locator('.project-card, .project-table-row, .compact-row').count() !== 1) {
  throw new Error('Search did not return the created project')
}

await page.goto(`${baseUrl}/categories`, { waitUntil: 'networkidle' })
await waitForApi()
await page.getByRole('button', { name: '新建分类' }).first().click()
const categoryName = `验收分类-${Date.now()}`
await page.locator('.modal input').first().fill(categoryName)
await page.getByRole('button', { name: '保存分类' }).click()
await page.locator('.category-card', { hasText: categoryName }).waitFor()

await page.goto(`${baseUrl}/settings`, { waitUntil: 'networkidle' })
await waitForApi()
await page.getByRole('button', { name: '外观设置' }).click()
await page.locator('.switch').first().check()
await page.getByRole('button', { name: '保存设置' }).click()
await page.getByText('设置已保存').waitFor()
if (await page.locator('html').getAttribute('data-compact') === null) throw new Error('Compact preference did not apply')

await page.goto(`${baseUrl}/workspace`, { waitUntil: 'networkidle' })
await waitForApi()
await screenshot('workspace-empty.png')
await page.locator('.workspace-welcome .primary-btn').click()
await page.locator('.picker-content > button').first().waitFor()
const welcomeHidden = await page.locator('.workspace-welcome').evaluate((node) => (
  getComputedStyle(node).visibility === 'hidden' || getComputedStyle(node).display === 'none'
))
if (!welcomeHidden) throw new Error('Workspace welcome layer stayed visible behind the project picker')
await screenshot('workspace-picker.png')
await page.locator('.picker-content > button').first().click()
await page.locator('.workspace-tab').first().waitFor()
await page.waitForTimeout(800)
await screenshot('workspace-open.png')

await page.goto(`${baseUrl}/monitoring`, { waitUntil: 'networkidle' })
await waitForApi()
await screenshot('monitoring.png')

await page.setViewportSize({ width: 390, height: 844 })
await page.goto(`${baseUrl}/dashboard`, { waitUntil: 'networkidle' })
await waitForApi()
await screenshot('dashboard-mobile.png')
await page.locator('.mobile-menu').click()
await page.locator('.sidebar.mobile-open').waitFor()
await page.waitForTimeout(300)
const mobileSidebar = await page.locator('.sidebar').boundingBox()
if (!mobileSidebar || mobileSidebar.x < 0) throw new Error('Mobile navigation did not open inside the viewport')
await screenshot('dashboard-mobile-nav.png')

await page.goto(`${baseUrl}/projects/${createdId}/edit`, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: '取消' }).click()
await page.goto(`${baseUrl}/projects/${createdId}`, { waitUntil: 'networkidle' })
await page.locator('.detail-actions .bordered').last().click()
await page.getByRole('button', { name: /删除项目/ }).click()
await page.getByRole('button', { name: '确认删除' }).click()
await page.waitForURL('**/projects', { timeout: 15_000 })

console.log(JSON.stringify({
  stats,
  cards,
  projects,
  createdId,
  categoryName,
  errors,
  failures,
}, null, 2))
await browser.close()
