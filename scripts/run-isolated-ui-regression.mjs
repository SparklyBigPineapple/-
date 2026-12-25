import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
const apiPort = process.env.HUB_ISOLATED_API_PORT ?? '4199'
const webPort = process.env.HUB_ISOLATED_WEB_PORT ?? '4197'
const baseUrl = process.env.HUB_ISOLATED_PREVIEW_URL ?? `http://127.0.0.1:${webPort}`
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'project-hub-ui-regression-'))
const dataDir = path.join(tempRoot, 'data')
const databasePath = path.join(dataDir, 'project-hub.db')
const output = path.resolve(process.argv[2] ?? 'ui-regression-isolated')

const account = {
  email: process.env.HUB_ADMIN_EMAIL ?? 'admin@projecthub.local',
  password: process.env.HUB_ADMIN_PASSWORD ?? 'hub123456',
}

fs.mkdirSync(dataDir, { recursive: true })
fs.copyFileSync(path.join(root, 'data', 'project-hub.db'), databasePath)

let apiProcess = null
let webProcess = null
let apiOutput = ''
let webOutput = ''

function startApi() {
  apiProcess = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: apiPort,
      HUB_DATA_DIR: dataDir,
      HUB_COOKIE_SECURE: 'false',
      HUB_ADMIN_EMAIL: account.email,
      HUB_ADMIN_PASSWORD: account.password,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  apiProcess.stdout.on('data', (chunk) => {
    apiOutput += chunk.toString()
  })
  apiProcess.stderr.on('data', (chunk) => {
    apiOutput += chunk.toString()
  })
}

async function waitForUrl(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`Timed out waiting for ${url}\n${apiOutput}\n${webOutput}`)
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null) return
  child.kill('SIGTERM')
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 5_000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function auditedResponse(pathname, cookie) {
  const response = await fetch(`http://127.0.0.1:${apiPort}${pathname}`, {
    headers: { cookie },
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`Isolated API ${pathname}: ${response.status} ${text}`)
  }
  return text ? JSON.parse(text) : null
}

async function apiRequest(pathname, options = {}) {
  const response = await fetch(`http://127.0.0.1:${apiPort}${pathname}`, {
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  })
  if (!response.ok) {
    throw new Error(`API ${options.method ?? 'GET'} ${pathname}: ${response.status()} ${await response.text()}`)
  }
  const result = { cookie: response.headers.get('set-cookie') }
  const contentType = response.headers.get('content-type') ?? ''
  return contentType.includes('application/json')
    ? { ...result, body: await response.json() }
    : result
}

try {
  startApi()
  await waitForUrl(`http://127.0.0.1:${apiPort}/api/health`)
  const loginResult = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(account),
  })
  if (!loginResult.cookie) throw new Error('Admin login did not return a session cookie')
  const cookie = loginResult.cookie.split(';', 1)[0]

  if (!process.env.HUB_ISOLATED_PREVIEW_URL) {
    webProcess = spawn(
      process.execPath,
      [
        'node_modules/vite/bin/vite.js',
    '--configLoader',
    'runner',
        '--host',
        '127.0.0.1',
        '--port',
        webPort,
        '--strictPort',
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          HUB_API_PORT: apiPort,
          HUB_STANDALONE_API: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )
    webProcess.stdout.on('data', (chunk) => {
      webOutput += chunk.toString()
    })
    webProcess.stderr.on('data', (chunk) => {
      webOutput += chunk.toString()
    })
    await waitForUrl(`http://127.0.0.1:${webPort}/`)
  }

  const browserLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(account),
  })
  if (!browserLogin.ok) throw new Error(`Browser API login failed: ${browserLogin.status()}`)
  const browserLoginCookie = (browserLogin.headers.get('set-cookie') ?? '').split(';', 1)[0]
  await browserLogin.body?.cancel()

  const childEnv = {
    ...process.env,
    HUB_ADMIN_EMAIL: account.email,
    HUB_ADMIN_PASSWORD: account.password,
  }
  const cookieHeader = `cookie: ${browserLoginCookie}`
  const regression = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/ui-regression.ts', output, baseUrl, baseUrl, cookieHeader],
    { cwd: root, encoding: 'utf8', env: childEnv },
  )
  console.error('UI regression stdout:', regression.stdout.slice(-2000))
  console.error('UI regression stderr:', regression.stderr.slice(-2000))
  const remaining = await auditedResponse('/api/projects', cookie)
  if (Array.isArray(remaining)) {
    for (const project of remaining.filter((item) => /^UI 回归项目 /.test(item.name))) {
      const response = await fetch(`http://127.0.0.1:${apiPort}/api/projects/${project.id}`, {
        method: 'DELETE',
        headers: { cookie },
      })
      if (!response.ok && response.status !== 404) {
        throw new Error(`Could not delete isolated regression project ${project.id}: ${response.status}`)
      }
    }
  }
  if (regression.status !== 0) {
    throw new Error(`UI regression failed\n${regression.stdout}\n${regression.stderr}`)
  }

  const database = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/database-audit-readonly.ts', databasePath],
    { cwd: root, encoding: 'utf8' },
  )
  if (database.status !== 0) throw new Error(`Database audit failed: ${database.stderr}`)
  const residual = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/find-regression-data.ts', databasePath, 'UI'],
    { cwd: root, encoding: 'utf8' },
  )
  const result = {
    output,
    databasePath,
    database: JSON.parse(database.stdout),
    residual: JSON.parse(residual.stdout),
    remainingProjects: remaining.length,
  }
  fs.mkdirSync(output, { recursive: true })
  fs.writeFileSync(path.join(output, 'isolated-result.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
  if (result.residual.projects.length || result.residual.tags.length || result.database.integrity !== 'ok' || result.database.foreignKeyViolations.length) {
    throw new Error(`Isolated database residue or integrity issue: ${JSON.stringify(result)}`)
  }
} finally {
  await stopProcess(webProcess)
  await stopProcess(apiProcess)
  fs.rmSync(tempRoot, { recursive: true, force: true })
}
