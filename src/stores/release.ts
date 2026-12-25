import { defineStore } from 'pinia'
import { api } from '../api'

export const useReleaseStore = defineStore('release', {
  state: () => ({
    started: false,
    current: null as { version: string; buildId: string } | null,
    frontendBuildId: __API_BUILD_ID__,
    expectedBuildId: __API_EXPECTED_BUILD_ID__ || __API_BUILD_ID__,
  }),
  actions: {
    async check() {
      try {
        const health = await api.health()
        this.current = { version: health.version, buildId: health.build_id }
      } catch {
        this.current = null
      }
    },
  },
})
