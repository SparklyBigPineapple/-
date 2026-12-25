import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const runtimeDirectory = path.resolve(
  process.env.HUB_RELEASE_DIR ?? path.join(root, '.release'),
)
const statePath = path.join(runtimeDirectory, 'runtime.json')
const envPath = path.join(runtimeDirectory, 'production.env')
const bootstrapMarkerPath = path.join(runtimeDirectory, 'bootstrap-started')
const bootstrapInputKeys = ['HUB_ADMIN_EMAIL', 'HUB_ADMIN_PASSWORD'] as const

type RuntimeState = {
  jwt_secret_sha256?: string
  bootstrap_complete?: boolean
  bootstrap_session_id?: string
}

const requiredKeys = [
  'HUB_ADMIN_EMAIL',
  'HUB_ADMIN_PASSWORD',
  'HUB_JWT_SECRET',
  'HUB_PRODUCTION_PORT',
] as const

function readState(): RuntimeState {
  if (!fs.existsSync(statePath)) return {}
  return JSON.parse(fs.readFileSync(statePath, 'utf8')) as RuntimeState
}

function writeState(state: RuntimeState) {
  const temporaryPath = `${statePath}.${process.pid}.tmp`
  try {
    fs.writeFileSync(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    if (fs.existsSync(statePath)) {
      fs.copyFileSync(temporaryPath, statePath)
      fs.unlinkSync(temporaryPath)
    } else {
      fs.renameSync(temporaryPath, statePath)
    }
  } finally {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath)
  }
}

function secretDigest(secret: string) {
  return crypto.createHash('sha256').update(secret).digest('hex')
}

function readRuntimeEnv() {
  if (!fs.existsSync(envPath)) throw new Error('Production runtime environment has not been initialized')
  const values: Record<string, string> = {}
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue
    const separator = line.indexOf('=')
    if (separator < 1) continue
    values[line.slice(0, separator)] = line.slice(separator + 1)
  }
  return values
}

function checkSavedSecret() {
  const state = readState()
  const values = readRuntimeEnv()
  const secret = values.HUB_JWT_SECRET ?? ''
  const keys = Object.keys(values).sort()
  if (JSON.stringify(keys) !== JSON.stringify([...requiredKeys].sort())) {
    throw new Error('Production runtime environment has an unexpected key set')
  }
  if (!secret || secretDigest(secret) !== state.jwt_secret_sha256) {
    throw new Error('Saved production JWT secret does not match its registered digest')
  }
  if (values.HUB_ADMIN_EMAIL.toLowerCase() !== 'admin@projecthub.local') {
    throw new Error('Unexpected administrator email')
  }
  if (/[\r\n]/.test(values.HUB_ADMIN_PASSWORD)) {
    throw new Error('Saved administrator password is invalid')
  }
  const sessionId = state.bootstrap_session_id ?? ''
  if (!/^[A-Za-z0-9-]{8,80}$/.test(sessionId)) {
    throw new Error('Configured production session ID is invalid')
  }
  if (!/^\d{2,5}$/.test(values.HUB_PRODUCTION_PORT)) {
    throw new Error('Unexpected production port')
  }
  return {
    saved: true,
    sessionId,
    secretLength: secret.length,
    bootstrapComplete: state.bootstrap_complete === true,
    bootstrapStarted: fs.existsSync(bootstrapMarkerPath),
    port: Number(values.HUB_PRODUCTION_PORT),
    administratorEmailConfigured: Boolean(values.HUB_ADMIN_EMAIL),
  }
}

function beginControlledBootstrap(email: string) {
  if (email !== 'admin@projecthub.local') throw new Error('Unexpected administrator email')
  const values = JSON.parse(fs.readFileSync(0, 'utf8')) as Record<string, unknown>
  const keys = Object.keys(values).sort()
  if (JSON.stringify(keys) !== JSON.stringify([...bootstrapInputKeys].sort())) {
    throw new Error('Bootstrap payload has unexpected keys')
  }
  const normalized = {} as Record<(typeof bootstrapInputKeys)[number], string>
  for (const key of bootstrapInputKeys) {
    const value = values[key]
    if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) {
      throw new Error(`Production environment value is invalid: ${key}`)
    }
    normalized[key] = value
  }
  if (normalized.HUB_ADMIN_EMAIL.toLowerCase() !== email) throw new Error('Administrator email does not match')
  if (normalized.HUB_ADMIN_PASSWORD.length < 8) throw new Error('Administrator password is invalid')
  const port = Number(process.env.HUB_PRODUCTION_PORT)
  if (port < 1024 || port > 65535) throw new Error('Production port is invalid')
  if (fs.existsSync(envPath) || fs.existsSync(statePath) || fs.existsSync(bootstrapMarkerPath)) {
    throw new Error('Runtime state already exists; refusing to overwrite it')
  }
  if (!/^[A-Za-z0-9-]{8,80}$/.test(process.env.HUB_BOOTSTRAP_SESSION_ID ?? '')) {
    throw new Error('A production session ID is required for the one-time bootstrap')
  }
  const secret = crypto.randomBytes(48).toString('base64url')
  fs.mkdirSync(runtimeDirectory, { recursive: true })
  try {
    fs.writeFileSync(
      envPath,
      [...requiredKeys].map((key) => {
        if (key === 'HUB_JWT_SECRET') return `${key}=${secret}`
        if (key === 'HUB_ADMIN_EMAIL') return `${key}=${normalized.HUB_ADMIN_EMAIL}`
        if (key === 'HUB_ADMIN_PASSWORD') return `${key}=${normalized.HUB_ADMIN_PASSWORD}`
        return `${key}=${port}`
      }).join('\n') + '\n',
      { mode: 0o600, flag: 'wx' },
    )
    writeState({
      jwt_secret_sha256: secretDigest(secret),
      bootstrap_complete: false,
      bootstrap_session_id: process.env.HUB_BOOTSTRAP_SESSION_ID,
    })
  } catch (error) {
    fs.rmSync(envPath, { force: true })
    fs.rmSync(statePath, { force: true })
    fs.rmSync(`${statePath}.${process.pid}.tmp`, { force: true })
    throw error
  }
  return {
    runtimeEnvironment: envPath,
    sessionId: process.env.HUB_BOOTSTRAP_SESSION_ID,
    jwtSecretConfigured: true,
    bootstrapPending: true,
  }
}

function portIsFree(port: number) {
  return new Promise<boolean>((resolve, reject) => {
    const remaining = new Set(['127.0.0.1', '::1'])
    const probes: net.Server[] = []
    let settled = false
    const finish = (available: boolean, error?: unknown) => {
      if (settled) return
      settled = true
      let pending = probes.length
      if (pending === 0) {
        if (error) reject(error)
        else resolve(available)
        return
      }
      for (const probe of probes) {
        if (!probe.listening) {
          pending -= 1
          probe.close()
        } else {
          probe.close(() => {
            pending -= 1
            if (pending === 0) {
              if (error) reject(error)
              else resolve(available)
            }
          })
        }
      }
      if (pending === 0) {
        if (error) reject(error)
        else resolve(available)
      }
    }
    for (const host of remaining) {
      const probe = net.createServer()
      probes.push(probe)
      probe.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE' || error.code === 'EACCES') finish(false)
        else finish(false, error)
      })
      probe.listen(port, host, () => {
        remaining.delete(host)
        if (remaining.size === 0) finish(true)
      })
    }
  })
}

async function bootRuntime() {
  const check = checkSavedSecret()
  const state = readState()
  if (state.bootstrap_complete === true) {
    if (!fs.existsSync(bootstrapMarkerPath)) {
      throw new Error('Production bootstrap completion marker is missing')
    }
  } else {
    if (process.env.HUB_BOOTSTRAP_SESSION_ID !== state.bootstrap_session_id) {
      throw new Error('Production session ID does not match the prepared runtime')
    }
    if (fs.existsSync(bootstrapMarkerPath)) {
      throw new Error('The one-time production bootstrap has already been started')
    }
    if (!(await portIsFree(check.port))) {
      throw new Error('Production port must be free before the one-time runtime claim')
    }
    const claimed = {
      ...state,
      bootstrap_complete: true,
    }
    writeState(claimed)
    fs.writeFileSync(bootstrapMarkerPath, `${JSON.stringify({
      started_at: new Date().toISOString(),
      session_id: state.bootstrap_session_id,
      port: check.port,
    }, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
  }
  const values = readRuntimeEnv()
  const secret = values.HUB_JWT_SECRET ?? ''
  if (!secret || secretDigest(secret) !== state.jwt_secret_sha256) {
    throw new Error('Saved production JWT secret does not match its registered digest')
  }
  process.env.HUB_ADMIN_EMAIL = values.HUB_ADMIN_EMAIL
  process.env.HUB_ADMIN_PASSWORD = values.HUB_ADMIN_PASSWORD
  process.env.HUB_JWT_SECRET = secret
  process.env.PORT = values.HUB_PRODUCTION_PORT
  process.env.NODE_ENV = 'production'
  process.env.PROJECT_HUB_PRODUCTION_BOOTSTRAP = 'verified'
  process.env.HUB_CONTROLLED_ENTRYPOINT = 'scripts/stage4-runtime.ts'
  return {
    secret,
    port: check.port,
    bootstrapComplete: true,
  }
}

const command = process.argv[2]
if (command === 'begin') {
  console.log(JSON.stringify(beginControlledBootstrap(process.argv[3] ?? ''), null, 2))
} else if (command === 'check') {
  const check = checkSavedSecret()
  console.log(JSON.stringify({ ...check, sessionId: '[configured]' }, null, 2))
} else if (command === 'inspect') {
  const state = readState()
  const values = fs.existsSync(envPath) ? readRuntimeEnv() : {}
  console.log(JSON.stringify({
    runtimeEnvironmentExists: fs.existsSync(envPath),
    configuredKeys: Object.keys(values).sort(),
    jwtSecretRegistered: Boolean(state.jwt_secret_sha256),
    jwtSecretPresent: Boolean(values.HUB_JWT_SECRET),
    bootstrapComplete: state.bootstrap_complete === true,
    bootstrapStarted: fs.existsSync(bootstrapMarkerPath),
  }, null, 2))
} else if (command === 'boot') {
  await bootRuntime()
  process.argv[1] = path.join(root, 'server', 'index.ts')
  await import('./start-production.ts')
} else {
  throw new Error('Usage: stage4-runtime <begin|check|inspect|boot>')
}
