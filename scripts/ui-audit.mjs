import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const output = path.resolve(process.argv[2] ?? 'ui-audit-baseline')
const baseUrl = (process.argv[3] ?? 'http://127.0.0.1:4177').replace(/\/$/, '')
const capture = process.argv.includes('--capture')
const credentialsAudit = process.argv.includes('--credentials-audit')
const suppliedEmail = process.argv.find((argument) => argument.startsWith('--email='))?.slice('--email='.length)
const suppliedPassword = process.argv.find((argument) => argument.startsWith('--password='))?.slice('--password='.length)
const environment = Object.fromEntries(
  fs.readFileSync(path.resolve('.release/production.env'), 'utf8')
    .split(/\r?\n/)
    .map((line) => {
      const separator = line.indexOf('=')
      return separator > 0 ? [line.slice(0, separator), line.slice(separator + 1)] : null
    })
    .filter(Boolean),
)
const account = {
  email: suppliedEmail ?? environment.HUB_ADMIN_EMAIL,
  password: suppliedPassword ?? environment.HUB_ADMIN_PASSWORD,
}
const pages = (id) => [
  ['dashboard', '/dashboard'],
  ['projects', '/projects'],
  ['project-detail', `/projects/${id}`],
  ['project-form', `/projects/${id}/edit`],
  ['tags', '/tags'],
  ['categories', '/categories'],
  ['resources', '/resources'],
  ['monitoring', '/monitoring'],
  ['settings', '/settings'],
  ['local-projects', '/local-projects'],
  ['activity', '/activity'],
  ['workspace', `/workspace/${id}`],
  ['not-found', '/not-a-valid-page'],
]
const viewports = [
  ['1440', 1440, 1000],
  ['1280', 1280, 900],
  ['1024', 1024, 768],
  ['390', 390, 844],
]
fs.mkdirSync(output, { recursive: true })

const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
})
const context = await browser.newContext()
const page = await context.newPage()
const errors = []
let currentLabel = ''

if (credentialsAudit) {
  try {
    const candidates = [
      ['runtime', environment.HUB_ADMIN_PASSWORD],
      ['documented-default', 'hub123456'],
    ]
    const outcomes = []
    for (const [name, password] of candidates) {
      await context.clearCookies()
      const response = await context.request.post(`${baseUrl}/api/auth/login`, {
        data: { email: environment.HUB_ADMIN_EMAIL, password },
      })
      outcomes.push({ candidate: name, status: response.status(), ok: response.ok() })
    }
    console.log(JSON.stringify({ outcomes }, null, 2))
  } finally {
    await browser.close()
  }
  process.exit()
}
page.on('console', (message) => {
  if (message.type() === 'error') errors.push({ page: currentLabel, console: message.text() })
})
page.on('pageerror', (error) => errors.push({ page: currentLabel, pageError: error.message }))
page.on('response', (response) => {
  if (response.url().startsWith(`${baseUrl}/api/`) && response.status() >= 400) {
    errors.push({
      page: currentLabel,
      api: `${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`,
    })
  }
})

async function visit(pathname) {
  await page.goto(`${baseUrl}${pathname}`, { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle', { timeout: 20_000 })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

try {
  await page.setViewportSize({ width: 1440, height: 1000 })
  currentLabel = 'login'
  await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' })
  await page.screenshot({ path: path.join(output, 'login-1440.png'), fullPage: true })
  const loginResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/auth/login'
    && response.request().method() === 'POST'
  )
  await page.locator('input[type="email"]').fill(account.email)
  await page.locator('input[autocomplete="current-password"]').fill(account.password)
  await page.locator('.login-submit').click()
  const response = await loginResponse
  if (!response.ok()) {
    throw new Error(`Login failed with HTTP ${response.status()}`)
  }
  await page.waitForURL((url) => url.pathname === '/dashboard', { timeout: 20_000 })
  await page.waitForLoadState('networkidle', { timeout: 20_000 })
  const projectsResponse = await context.request.get(`${baseUrl}/api/projects`)
  if (!projectsResponse.ok()) throw new Error(`Projects request failed with HTTP ${projectsResponse.status()}`)
  const projects = await projectsResponse.json()
  const projectId = projects.find((project) => project.project_code === 'ECMS')?.id ?? projects[0]?.id
  if (!projectId) throw new Error('No real project is available to audit')
  fs.writeFileSync(path.join(output, 'context.json'), JSON.stringify({ projectId, pages: pages(projectId) }, null, 2))

  const reports = []
  for (const [label, width, height] of viewports) {
    await page.setViewportSize({ width, height })
    currentLabel = `login-${label}`
    await visit('/login')
    for (const [name, pathname] of pages(projectId)) {
      currentLabel = `${label}-${name}`
      await visit(pathname)
      const metrics = await page.evaluate(() => {
        const textNodeSizes = []
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const node = walker.currentNode
          if (!node.textContent?.trim() || !node.parentElement) continue
          const style = getComputedStyle(node.parentElement)
          if (style.display === 'none' || style.visibility === 'hidden') continue
          const rect = node.parentElement.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) continue
          textNodeSizes.push(Number.parseFloat(style.fontSize))
        }
        const headings = [...document.querySelectorAll('h1, h2, .page-heading h1')]
          .filter((element) => element.getBoundingClientRect().width > 0)
          .map((element) => ({
            text: element.textContent?.trim().slice(0, 80),
            fontSize: getComputedStyle(element).fontSize,
          }))
        const targets = [...document.querySelectorAll('button, a, input, select, textarea')]
          .filter((element) => {
            const style = getComputedStyle(element)
            const rect = element.getBoundingClientRect()
            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
          })
        const smallTargets = targets.filter((element) => {
          const rect = element.getBoundingClientRect()
          return rect.width < 34 || rect.height < 30
        })
        const clippedText = []
        for (const element of document.querySelectorAll('h1, h2, h3, p, span, button, a, td, th')) {
          if (![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue
          const style = getComputedStyle(element)
          if (style.display === 'none' || style.visibility === 'hidden') continue
          if (element.scrollWidth > element.clientWidth + 1 && style.overflowX !== 'visible') {
            clippedText.push(element.textContent.trim().slice(0, 80))
          }
        }
        return {
          url: location.pathname,
          viewport: { width: innerWidth, height: innerHeight },
          documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          bodyOverflow: document.body.scrollWidth - document.body.clientWidth,
          smallTextCount: textNodeSizes.filter((size) => size < 12).length,
          textCount: textNodeSizes.length,
          minimumTextSize: textNodeSizes.length ? Math.min(...textNodeSizes) : null,
          headings,
          controlCount: targets.length,
          smallTargetCount: smallTargets.length,
          clippedText: clippedText.slice(0, 20),
        }
      })
      if (capture) {
        await page.screenshot({ path: path.join(output, `${label}-${name}.png`), fullPage: true })
      }
      reports.push({ label: currentLabel, ...metrics })
    }
  }
  fs.writeFileSync(path.join(output, 'metrics.json'), JSON.stringify({ reports, errors }, null, 2))
  console.log(JSON.stringify({
    reports: reports.length,
    errors: errors.length,
    overflows: reports.filter((report) => report.documentOverflow > 1).length,
    pagesWithSub12pxText: reports.filter((report) => report.smallTextCount > 0).length,
    sample: reports.slice(0, 4),
  }, null, 2))
} finally {
  await browser.close()
}
