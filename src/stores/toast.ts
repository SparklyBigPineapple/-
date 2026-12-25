import { defineStore } from 'pinia'

export interface Notice {
  id: number
  message: string
  type: 'success' | 'error' | 'info'
  persistent?: boolean
}

export const useToastStore = defineStore('toast', {
  state: () => ({ items: [] as Notice[], nextId: 1 }),
  actions: {
    show(message: string, type: Notice['type'] = 'success', options: Pick<Notice, 'persistent'> = {}) {
      const id = this.nextId++
      this.items.push({ id, message, type, persistent: options.persistent })
      if (!options.persistent) setTimeout(() => this.remove(id), 3600)
    },
    remove(id: number) {
      this.items = this.items.filter((item) => item.id !== id)
    },
    replaceByPrefix(prefix: string, message: string, type: Notice['type']) {
      this.items = this.items.filter((item) => !item.message.startsWith(prefix))
      this.show(message, type, { persistent: true })
    },
  },
})
