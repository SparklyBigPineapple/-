import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const metadataPath = path.join(root, 'data', 'release', 'build-meta.json')
const sourceDirectories = ['src', 'server', 'scripts'].map((directory) => path.join(root, directory))

function fail(message: string): never {
  throw new Error(message)
}

function hashFiles(files: string[]) {
  const hash = crypto.createHash('sha256')
  for (const file of files) {
    hash.update(file)
    hash.update(fs.readFileSync(file))
  }
  return hash.digest('hex')
}

function trackedSourceFiles() {
  const discovered = execFileSync(
    'rg',
    ['--files', ...sourceDirectories.map((directory) => path.relative(root, directory))],
    { cwd: root, encoding: 'utf8' },
  )
    .split(/\r?\n/)
    .map((file) => file.trim())
    .filter(Boolean)
    .filter((file) => !file.endsWith('.test.ts') && file.replaceAll('\\', '/') !== 'scripts/start-production.ts')
    .sort()
    .map((file) => path.join(root, file))
  return [...discovered, ...['index.html', 'tsconfig.json', 'vite.config.ts'].map((file) => path.join(root, file))]
}

const files = trackedSourceFiles()
const sourceHash = hashFiles(files)
const existing = fs.existsSync(metadataPath)
  ? JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as Record<string, unknown>
  : null
const requested = process.env.HUB_BUILD_ID?.trim() || process.argv[2]?.trim() || ''
const buildId = requested || (
  existing?.source_hash === sourceHash && typeof existing.build_id === 'string'
    ? existing.build_id
    : `stage4-${sourceHash.slice(0, 12)}`
)

if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{7,95}$/.test(buildId)) {
  fail('HUB_BUILD_ID 需为 8 至 96 个字母、数字或 . _ + - 字符')
}

const metadata = {
  build_id: buildId,
  source_hash: sourceHash,
  prepared_at: new Date().toISOString(),
}
fs.mkdirSync(path.dirname(metadataPath), { recursive: true })
fs.writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`)

console.log(JSON.stringify({
  ...metadata,
  runtimeEnvCommand: `$env:HUB_BUILD_ID='${buildId}'`,
}, null, 2))
