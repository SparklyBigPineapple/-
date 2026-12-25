import { defineStore } from 'pinia'
import { api } from '../api'
import type { User } from '../types'

export const useSessionStore = defineStore('session', {
  state: () => ({
    user: null as User | null,
    checked: false,
  }),
  actions: {
    async restore() {
      try {
        this.user = await api.me() ?? null
      } catch (error) {
        if (!(error instanceof Error && 'anonymous' in error && error.anonymous)) {
          console.error(error)
        }
        this.user = null
      } finally {
        this.checked = true
      }
    },
    async login(email: string, password: string) {
      this.user = await api.login(email, password)
      this.checked = true
    },
    async logout() {
      await api.logout()
      this.user = null
    },
    applyPreferences(compact: boolean) {
      document.documentElement.toggleAttribute('data-compact', compact)
      if (this.user) this.user.preferences = { ...this.user.preferences, compact }
    },
    setPreferences(preferences: NonNullable<User['preferences']>) {
      if (this.user) this.user.preferences = preferences
      this.applyPreferences(Boolean(preferences.compact))
    },
    async updateName(name: string) {
      const user = await api.updateProfile(name)
      this.user = user
    },
  },
})
