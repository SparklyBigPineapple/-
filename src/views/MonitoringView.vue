<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Activity, AlertTriangle, CheckCircle2, ChevronDown, CircleDot, Clock3,
  LoaderCircle, RefreshCw, ServerCrash, Zap,
} from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { HealthCheck, Project } from '../types'
import StatusBadge from '../components/StatusBadge.vue'
import ProjectMark from '../components/ProjectMark.vue'

const router = useRouter()
const toast = useToastStore()
const projects = ref<Project[]>([])
const history = ref<(HealthCheck & { project_name: string })[]>([])
const summary = ref<Record<string, number>>({})
const loading = ref(true)
const checkingAll = ref(false)
const filter = ref('ALL')
const checkingId = ref<number | null>(null)
const filtered = computed(() => filter.value === 'ALL'
  ? projects.value
  : projects.value.filter((project) => project.status === filter.value))

async function load() {
  try {
    const result = await api.monitoring()
    projects.value = result.projects
    history.value = result.history
    summary.value = result.summary
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '监控数据加载失败', 'error')
  } finally {
    loading.value = false
  }
}

async function check(project: Project) {
  checkingId.value = project.id
  try {
    const result = await api.check(project.id)
    project.status = result.status as Project['status']
    project.response_time = result.response_time
    await load()
    toast.show(result.detail ?? (result.status === 'RUNNING' ? '服务响应正常' : '服务暂时无法访问'), result.status === 'RUNNING' ? 'success' : 'error')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '健康检查失败', 'error')
  } finally {
    checkingId.value = null
  }
}

async function checkAll() {
  if (!projects.value.some((project) => project.default_url)) {
    toast.show('没有配置访问地址的项目可检测', 'info')
    return
  }
  checkingAll.value = true
  try {
    const targets = projects.value.filter((project) => project.default_url)
    const results = await Promise.allSettled(targets.map((project) => api.check(project.id)))
    await load()
    const failed = results.filter((result) => result.status === 'rejected').length
    toast.show(
      failed ? `${results.length - failed} 个项目已检测，${failed} 个请求失败` : `${results.length} 个项目已完成检测`,
      failed ? 'error' : 'success',
    )
  } finally {
    checkingAll.value = false
  }
}

const time = (value: string) => new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date(value))

onMounted(load)
</script>

<template>
  <div class="page monitoring-page">
    <header class="page-heading">
      <div><span class="page-eyebrow">SERVICE HEALTH</span><h1>运行监控</h1><p>统一了解项目访问状态和最近的检测记录。</p></div>
      <button class="primary-btn" :disabled="checkingAll" @click="checkAll"><LoaderCircle v-if="checkingAll" :size="16" class="spin" /><RefreshCw v-else :size="16" />{{ checkingAll ? '正在检测' : '全部检测' }}</button>
    </header>
    <div class="monitor-summary">
      <div class="monitor-stat"><span class="monitor-icon green"><CheckCircle2 :size="18" /></span><div><span>正常运行</span><strong>{{ summary.running ?? 0 }}</strong></div></div>
      <div class="monitor-stat"><span class="monitor-icon red"><ServerCrash :size="18" /></span><div><span>无法访问</span><strong>{{ summary.abnormal ?? 0 }}</strong></div></div>
      <div class="monitor-stat"><span class="monitor-icon blue"><Activity :size="18" /></span><div><span>平均响应</span><strong>{{ summary.avg_response ? Math.round(summary.avg_response) : '—' }}<small> ms</small></strong></div></div>
      <div class="monitor-stat"><span class="monitor-icon neutral"><CircleDot :size="18" /></span><div><span>检测项目</span><strong>{{ summary.total ?? 0 }}</strong></div></div>
    </div>

    <div class="monitor-grid">
      <section class="surface monitor-table-surface">
        <div class="section-heading monitor-heading">
          <div><h2>项目状态</h2><span>健康检查会以 HTTP 响应作为依据</span></div>
          <label class="select-control small-select">
            <select v-model="filter"><option value="ALL">全部状态</option><option value="RUNNING">运行中</option><option value="UNREACHABLE">无法访问</option><option value="STOPPED">已停止</option></select>
            <ChevronDown :size="13" />
          </label>
        </div>
        <div class="monitor-list">
          <div v-for="project in filtered" :key="project.id" class="monitor-row">
            <button class="monitor-project" @click="router.push(`/projects/${project.id}`)">
              <ProjectMark :project="project" size="sm" />
              <span><strong>{{ project.name }}</strong><small>{{ project.default_url || '未配置访问地址' }}</small></span>
            </button>
            <StatusBadge :status="project.status" compact />
            <span class="monitor-response">{{ project.response_time ? `${project.response_time} ms` : '—' }}</span>
            <span class="monitor-checked">{{ project.checked_at ? time(project.checked_at) : '未检测' }}</span>
            <button class="icon-btn" :disabled="checkingId === project.id || !project.default_url" @click="check(project)"><RefreshCw :size="15" :class="{ spin: checkingId === project.id }" /></button>
          </div>
        </div>
      </section>

      <aside class="surface check-history-panel">
        <div class="section-heading"><div><h2>检测历史</h2><span>最新检查记录</span></div><Clock3 :size="17" class="section-icon" /></div>
        <div v-if="history.length" class="timeline">
          <div v-for="item in history.slice(0, 12)" :key="item.id" class="timeline-item">
            <span class="timeline-dot" :class="item.status === 'RUNNING' ? 'is-success' : 'is-danger'"><i /></span>
            <div><strong>{{ item.project_name }}</strong><span>{{ item.status === 'RUNNING' ? '响应正常' : '无法访问' }} · {{ item.response_time }} ms</span><small>{{ time(item.checked_at) }}</small></div>
          </div>
        </div>
        <div v-else class="inline-empty">尚无检查记录</div>
      </aside>
    </div>
    <div class="monitor-note"><AlertTriangle :size="15" /><span>URL 可访问仅表示服务入口响应正常，不代表项目内所有业务功能均可用。</span></div>
  </div>
</template>
