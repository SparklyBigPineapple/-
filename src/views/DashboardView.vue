<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowUpRight, Boxes, CircleAlert, Clock3, Heart, Layers3, MonitorDot,
  Plus, RefreshCw, Server, SquareArrowOutUpRight, Zap,
} from 'lucide-vue-next'
import { api } from '../api'
import { useSessionStore } from '../stores/session'
import { useToastStore } from '../stores/toast'
import type { DashboardData, Project } from '../types'
import ProjectCard from '../components/ProjectCard.vue'
import ProjectMark from '../components/ProjectMark.vue'
import StatusBadge from '../components/StatusBadge.vue'

const router = useRouter()
const session = useSessionStore()
const toast = useToastStore()
const data = ref<DashboardData | null>(null)
const loading = ref(true)
const refreshing = ref(false)

const greeting = computed(() => {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了'
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
})
const dateText = new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', weekday: 'long',
}).format(new Date())

const stats = computed(() => data.value ? [
  { label: '全部项目', value: data.value.stats.total, icon: Boxes, filter: '/projects', tone: 'neutral' },
  { label: '运行中', value: data.value.stats.running, icon: Zap, filter: '/projects?status=RUNNING', tone: 'success' },
  { label: '服务器项目', value: data.value.stats.server, icon: Server, filter: '/projects?source=SERVER', tone: 'blue' },
  { label: '本地项目', value: data.value.stats.local, icon: MonitorDot, filter: '/local-projects', tone: 'violet' },
  { label: '异常项目', value: data.value.stats.abnormal, icon: CircleAlert, filter: '/projects?status=UNREACHABLE', tone: 'danger' },
  { label: '我的收藏', value: data.value.stats.favorites, icon: Heart, filter: '/projects/favorites', tone: 'amber' },
] : [])

async function load() {
  try {
    data.value = await api.dashboard()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '数据加载失败', 'error')
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

async function favorite(project: Project) {
  try {
    const updated = await api.favorite(project.id)
    if (data.value) data.value.stats.favorites += updated.favorite ? 1 : -1
    await load()
    toast.show(updated.favorite ? '已加入收藏' : '已取消收藏')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '收藏状态更新失败', 'error')
  }
}

async function openProject(project: Project) {
  try {
    await api.openProject(project.id)
    await router.push(`/workspace/${project.id}`)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目打开失败', 'error')
  }
}

async function refreshAll() {
  refreshing.value = true
  const candidates = data.value?.featured.filter((project) => project.default_url) ?? []
  await Promise.all(candidates.map((project) => api.check(project.id).catch(() => null)))
  await load()
  toast.show('运行状态已刷新')
}

function relativeTime(value: string) {
  const delta = Date.now() - new Date(value).getTime()
  if (delta < 60_000) return '刚刚'
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`
  return `${Math.floor(delta / 86_400_000)} 天前`
}

const activityIcon = (action: string) => {
  if (action === 'CREATED') return Plus
  if (action === 'STATUS_CHECK') return RefreshCw
  if (action === 'UPDATED') return Layers3
  return Zap
}

onMounted(load)
</script>

<template>
  <div class="page dashboard-page">
    <header class="page-heading dashboard-heading">
      <div>
        <div class="heading-kicker">
          <span>{{ dateText }}</span>
          <span class="online-label"><i /> 工作空间在线</span>
        </div>
        <h1>{{ greeting }}，{{ session.user?.name }}</h1>
        <p>这里是你的项目全景。快速了解运行状态，继续最近的工作。</p>
      </div>
      <div class="heading-actions">
        <button class="secondary-btn" :disabled="refreshing" @click="refreshAll">
          <RefreshCw :size="16" :class="{ spin: refreshing }" /> 刷新状态
        </button>
        <button class="primary-btn" @click="router.push('/projects/create')">
          <Plus :size="17" /> 新建项目
        </button>
      </div>
    </header>

    <div v-if="loading" class="dashboard-skeleton">
      <div class="skeleton overview-skeleton" />
    </div>
    <section v-else class="dashboard-overview" aria-label="项目运行概览">
      <button class="overview-primary" @click="router.push('/projects?status=RUNNING')">
        <span class="overview-kicker"><span class="pulse-dot" />运行概览</span>
        <span class="overview-value">
          {{ data?.stats.running ?? 0 }}
          <small>/ {{ data?.stats.total ?? 0 }} 项目在线</small>
        </span>
        <span class="overview-copy">
          工作空间共有 {{ data?.stats.total ?? 0 }} 个项目，{{ data?.stats.abnormal ?? 0 }} 个需要关注。
        </span>
        <span class="overview-link">查看运行中的项目 <ArrowUpRight :size="15" /></span>
      </button>
      <div class="overview-metrics">
        <button
          v-for="stat in stats.filter((item) => item.label !== '全部项目' && item.label !== '运行中')"
          :key="stat.label"
          @click="router.push(stat.filter)"
        >
          <span class="metric-icon" :class="`tone-${stat.tone}`">
            <component :is="stat.icon" :size="16" />
          </span>
          <span class="metric-copy">
            <span>{{ stat.label }}</span>
            <strong>{{ String(stat.value ?? 0).padStart(2, '0') }}</strong>
          </span>
          <ArrowUpRight :size="14" class="metric-arrow" />
        </button>
      </div>
    </section>

    <div class="dashboard-columns">
      <section class="flat-section featured-section">
        <div class="section-heading">
          <div>
            <h2>我的项目</h2>
            <span>{{ data?.featured.length ?? 0 }} 个置顶项目</span>
          </div>
          <button class="text-btn" @click="router.push('/projects')">查看全部 <ArrowUpRight :size="14" /></button>
        </div>
        <div v-if="loading" class="project-grid dashboard-project-grid">
          <div v-for="i in 4" :key="i" class="skeleton card-skeleton" />
        </div>
        <div v-else class="project-grid dashboard-project-grid">
          <ProjectCard
            v-for="project in data?.featured"
            :key="project.id"
            :project="project"
            @favorite="favorite"
            @open="openProject"
          />
        </div>
        <div v-if="!loading && !data?.featured.length" class="inline-empty">
          还没有展示中的项目，可在项目设置中将其标记为展示项目。
        </div>
      </section>

      <aside class="dashboard-aside">
        <section class="flat-section recent-panel">
          <div class="section-heading">
            <div>
              <h2>最近访问</h2>
              <span>继续之前的工作</span>
            </div>
            <Clock3 :size="17" class="section-icon" />
          </div>
          <div v-if="data?.recent.length" class="recent-list">
            <button
              v-for="project in data.recent"
              :key="project.id"
              class="recent-item"
              :title="project.name"
              @click="openProject(project)"
            >
              <ProjectMark :project="project" size="sm" />
              <span class="recent-copy">
                <strong>{{ project.name }}</strong>
                <span>{{ relativeTime(project.last_opened_at!) }}</span>
              </span>
              <SquareArrowOutUpRight :size="15" class="muted-icon" />
            </button>
          </div>
          <div v-else class="recent-empty">打开项目后会出现在这里</div>
        </section>

        <section class="flat-section quick-panel">
          <div class="section-heading">
            <div><h2>快捷入口</h2><span>常用操作</span></div>
          </div>
          <div class="quick-grid">
            <button @click="router.push('/projects/create')"><Plus :size="17" /><span>新建项目</span></button>
            <button @click="router.push('/workspace')"><MonitorDot :size="17" /><span>项目浏览器</span></button>
            <button @click="router.push('/monitoring')"><CircleAlert :size="17" /><span>运行监控</span></button>
            <button @click="router.push('/categories')"><Layers3 :size="17" /><span>分类管理</span></button>
          </div>
        </section>
      </aside>
    </div>

    <div class="dashboard-bottom">
      <section class="flat-section activity-panel">
        <div class="section-heading">
          <div><h2>项目动态</h2><span>最近的项目变更记录</span></div>
          <button class="text-btn" @click="router.push('/activity')">全部动态 <ArrowUpRight :size="14" /></button>
        </div>
        <div class="activity-list">
          <div v-for="item in data?.activity" :key="item.id" class="activity-row">
            <span class="activity-icon"><component :is="activityIcon(item.action)" :size="15" /></span>
            <span class="activity-content">
              <strong>{{ item.detail }}</strong>
              <span>{{ item.project_name ?? '系统' }} · {{ relativeTime(item.created_at) }}</span>
            </span>
          </div>
        </div>
      </section>

      <section class="flat-section categories-panel">
        <div class="section-heading">
          <div><h2>项目分类</h2><span>按类型查看项目</span></div>
          <button class="text-btn" @click="router.push('/categories')">管理 <ArrowUpRight :size="14" /></button>
        </div>
        <div class="category-bars">
          <button
            v-for="category in data?.categories"
            :key="category.id"
            @click="router.push(`/projects?category=${category.id}`)"
          >
            <span class="category-bar-label"><i :style="{ background: category.color }" />{{ category.name }}</span>
            <span class="bar-track">
              <i
                :style="{
                  width: `${((category.project_count ?? 0) / Math.max(1, ...(data?.categories.map(c => c.project_count) ?? [1]))) * 100}%`,
                  background: category.color,
                }"
              />
            </span>
            <b>{{ category.project_count }}</b>
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
