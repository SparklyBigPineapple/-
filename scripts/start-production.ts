import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.env.PROJECT_HUB_PRODUCTION_BOOTSTRAP !== 'verified') {
  throw new Error('Production must start through scripts/stage4-runtime.ts boot')
}

const expectedEntry = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'server',
  'index.ts',
)
const activeEntry = path.resolve(process.argv[1] ?? '')
if (activeEntry !== expectedEntry) {
  throw new Error('Production entry must be server/index.ts')
}

const metadataPath = new URL('../data/release/build-meta.json', import.meta.url)
const prepared = fs.existsSync(metadataPath)
  ? JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as { build_id?: string }
  : null
const buildId = process.env.HUB_BUILD_ID?.trim() || prepared?.build_id?.trim()
if (!buildId) {
  throw new Error('No release build ID found. Run npm run release:prepare first.')
}

process.env.NODE_ENV = 'production'
process.env.HUB_BUILD_ID = buildId

await import('../server/index.ts')
