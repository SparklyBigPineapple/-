import assert from 'node:assert/strict'
import { test } from 'node:test'

test('production startup requires an explicit JWT secret', async () => {
  const originalNodeEnv = process.env.NODE_ENV
  const originalSecret = process.env.HUB_JWT_SECRET
  process.env.NODE_ENV = 'production'
  delete process.env.HUB_JWT_SECRET
  try {
    await assert.rejects(
      import(`./config.ts?production-secret-check=${Date.now()}`),
      /HUB_JWT_SECRET must be configured/,
    )
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
    if (originalSecret === undefined) delete process.env.HUB_JWT_SECRET
    else process.env.HUB_JWT_SECRET = originalSecret
  }
})
