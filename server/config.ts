import fs from 'node:fs'
import path from 'node:path'

const fallbackJwtSecret = 'development-only-project-hub-secret-change-before-deploying'
const configuredJwtSecret = process.env.HUB_JWT_SECRET?.trim()

if (process.env.NODE_ENV === 'production' && !configuredJwtSecret) {
  throw new Error('HUB_JWT_SECRET must be configured outside development')
}

export const PORT = Number(process.env.PORT ?? 4177)
export const HOST = process.env.HOST ?? '0.0.0.0'
export const DATA_DIR = path.resolve(process.env.HUB_DATA_DIR ?? 'data')
export const DB_PATH = path.join(DATA_DIR, 'project-hub.db')
export const JWT_SECRET = configuredJwtSecret ?? fallbackJwtSecret
export const COOKIE_NAME = 'hub_session'
export const DEMO_ACCOUNT = {
  email: process.env.HUB_ADMIN_EMAIL ?? 'admin@projecthub.local',
  password: process.env.HUB_ADMIN_PASSWORD ?? 'hub123456',
  name: '林航',
}
