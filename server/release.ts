import { readFileSync } from 'node:fs'

const packageMetadata = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string }

export const APP_VERSION = packageMetadata.version
export const DEFAULT_BUILD_ID = `${APP_VERSION}+source`
export const BUILD_ID = process.env.HUB_BUILD_ID?.trim() || DEFAULT_BUILD_ID

export function releaseMetadata() {
  return {
    version: APP_VERSION,
    build_id: BUILD_ID,
  }
}
