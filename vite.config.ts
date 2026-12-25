import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import express from 'express'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const packageMetadata = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}
const root = fileURLToPath(new URL('.', import.meta.url))
const releasePath = new URL('./data/release/build-meta.json', import.meta.url)
if (!existsSync(releasePath)) {
  throw new Error('Release metadata is missing. Run npm run release:prepare before building.')
}
const releaseMetadata = JSON.parse(readFileSync(releasePath, 'utf8')) as { build_id: string }

async function apiServer() {
  const { default: app } = await import('./server/app')
  return {
    name: 'project-hub-api',
    configureServer(server: { middlewares: { use: (fn: express.Express) => void } }) {
      server.middlewares.use(app)
    },
  }
}

export default defineConfig({
  root,
  // A production bundle does not serve the API; load the Express app only in development.
  plugins: [vue(), ...(process.env.NODE_ENV === 'production' || process.env.HUB_STANDALONE_API ? [] : [await apiServer()])],
  define: {
    __APP_VERSION__: JSON.stringify(packageMetadata.version),
    __API_BUILD_ID__: JSON.stringify(releaseMetadata.build_id),
    __API_EXPECTED_BUILD_ID__: 'undefined',
  },
  server: {
    port: 5173,
    proxy: process.env.HUB_STANDALONE_API
      ? {
          '/api': {
            target: `http://127.0.0.1:${process.env.HUB_API_PORT ?? '4199'}`,
            changeOrigin: false,
          },
        }
      : undefined,
  },
})
