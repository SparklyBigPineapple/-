<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { CircleDot, Plus, RefreshCw, Settings2, Sparkles, Trash2, UserRound } from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { Activity } from '../types'

const router = useRouter()
const toast = useToastStore()
const activity = ref<Activity[]>([])
const loading = ref(true)

const icon = (action: string) => {
  if (action === 'CREATED') return Plus
  if (action === 'DELETED') return Trash2
  if (action === 'STATUS_CHECK') return RefreshCw
  if (action === 'UPDATED') return Settings2
  return Sparkles
}
const relative = (value: string) => {
  const delta = Date.now() - new Date(value).getTime()
  if (delta < 60_000) return '刚刚'
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`
  return `${Math.floor(delta / 86_400_000)} 天前`
}
onMounted(async () => {
  try {
    activity.value = await api.activity()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目动态加载失败', 'error')
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="page activity-page">
    <header class="page-heading"><div><span class="page-eyebrow">RECENT ACTIVITY</span><h1>项目动态</h1><p>查看工作空间内最近发生的变更。</p></div></header>
    <div v-if="loading" class="skeleton activity-loading" />
    <section v-else class="surface activity-feed">
      <div v-if="!activity.length" class="inline-empty">还没有项目动态</div>
      <article v-for="item in activity" :key="item.id" class="activity-feed-item">
        <span class="activity-feed-icon"><component :is="icon(item.action)" :size="16" /></span>
        <div class="activity-feed-content">
          <strong>{{ item.detail }}</strong>
          <span>{{ item.project_name ?? '工作空间' }}</span>
        </div>
        <time>{{ relative(item.created_at) }}</time>
        <button v-if="item.project_id" class="text-btn" @click="router.push(`/projects/${item.project_id}`)">查看项目</button>
      </article>
    </section>
  </div>
</template>
