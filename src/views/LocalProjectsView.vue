<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowUpRight, Check, Clipboard, Code2, Copy, FolderOpen, HardDrive,
  LoaderCircle, MonitorDot, Play, Plus, RefreshCw, Search, Terminal,
} from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { Project } from '../types'
import ProjectMark from '../components/ProjectMark.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'

const router = useRouter()
const toast = useToastStore()
const projects = ref<Project[]>([])
const loading = ref(true)
const search = ref('')
const checkingId = ref<number | null>(null)
const activeProject = ref<Project | null>(null)
const localOnly = computed(() => projects.value
  .filter((project) => project.source_type === 'LOCAL')
  .filter((project) => !search.value || project.name.toLowerCase().includes(search.value.toLowerCase())))
const runningCount = computed(() => localOnly.value.filter((project) => project.status === 'RUNNING').length)

async function load() {
  try {
    const all = await api.projects()
    projects.value = all
    if (!activeProject.value) activeProject.value = all.find((project) => project.source_type === 'LOCAL') ?? null
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '本地项目加载失败', 'error')
  } finally {
    loading.value = false
  }
}

async function open(project: Project) {
  try {
    await api.openProject(project.id)
    await router.push(`/workspace/${project.id}`)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目打开失败', 'error')
  }
}

async function check(project: Project) {
  checkingId.value = project.id
  try {
    const result = await api.check(project.id)
    project.status = result.status as Project['status']
    project.response_time = result.response_time
    toast.show(result.detail ?? (result.status === 'RUNNING' ? '本地服务可访问' : '未能连接到本地服务'), result.status === 'RUNNING' ? 'success' : 'error')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '健康检查失败', 'error')
  } finally {
    checkingId.value = null
  }
}

async function copyCommand(command: string) {
  try {
    await navigator.clipboard.writeText(command)
    toast.show('启动命令已复制')
  } catch {
    toast.show('无法写入剪贴板', 'error')
  }
}

onMounted(load)
</script>

<template>
  <div class="page local-page">
    <header class="page-heading">
      <div><span class="page-eyebrow">LOCAL DEVELOPMENT</span><h1>本地项目</h1><p>登记你的本机服务与开发目录，在一个视图中管理运行入口。</p></div>
      <button class="primary-btn" @click="router.push('/projects/create')"><Plus :size="17" /> 登记本地项目</button>
    </header>
    <div class="local-overview">
      <div class="local-overview-main">
        <span class="local-illustration"><HardDrive :size="22" /><i class="local-led" /></span>
        <div><h2>本机开发环境</h2><p>{{ localOnly.length }} 个项目，{{ runningCount }} 个服务正在运行</p></div>
      </div>
      <div class="local-summary-stat"><span>可访问</span><strong>{{ runningCount }}</strong></div>
      <div class="local-summary-stat"><span>已停止</span><strong>{{ localOnly.filter(p => p.status === 'STOPPED').length }}</strong></div>
      <div class="local-summary-stat"><span>待检测</span><strong>{{ localOnly.filter(p => p.status === 'UNKNOWN').length }}</strong></div>
      <label class="local-search"><Search :size="16" /><input v-model="search" placeholder="搜索本地项目..." /></label>
    </div>
    <div v-if="loading" class="skeleton local-loading" />
    <div v-else-if="!localOnly.length" class="empty-surface">
      <EmptyState title="还没有本地项目" description="登记本机目录和访问地址后，可以从这里直接启动工作。"><button class="primary-btn" @click="router.push('/projects/create')"><Plus :size="16" /> 登记项目</button></EmptyState>
    </div>
    <div v-else class="local-layout">
      <section class="local-project-list">
        <article
          v-for="project in localOnly"
          :key="project.id"
          class="local-project-row"
          :class="{ selected: activeProject?.id === project.id }"
          @click="activeProject = project"
        >
          <ProjectMark :project="project" />
          <div class="local-project-name"><h3>{{ project.name }}</h3><code>{{ project.local_path || '未登记目录' }}</code></div>
          <span class="local-url">{{ project.default_url || '未配置地址' }}</span>
          <StatusBadge :status="project.status" compact />
          <button class="icon-btn" :disabled="checkingId === project.id" @click.stop="check(project)"><RefreshCw :size="15" :class="{ spin: checkingId === project.id }" /></button>
          <button class="icon-btn primary-icon" :disabled="!project.default_url" @click.stop="open(project)"><ArrowUpRight :size="16" /></button>
        </article>
      </section>
      <aside v-if="activeProject" class="surface local-detail">
        <div class="local-detail-heading">
          <ProjectMark :project="activeProject" size="lg" />
          <div><h2>{{ activeProject.name }}</h2><span>{{ activeProject.project_code }}</span></div>
        </div>
        <StatusBadge :status="activeProject.status" />
        <p>{{ activeProject.description }}</p>
        <div class="local-detail-block">
          <span><FolderOpen :size="15" /> 本地目录</span>
          <code>{{ activeProject.local_path || '未登记' }}</code>
        </div>
        <div class="local-detail-block">
          <span><MonitorDot :size="15" /> 开发地址</span>
          <code>{{ activeProject.default_url || '未配置' }}</code>
        </div>
        <div class="local-detail-block">
          <span><Terminal :size="15" /> 启动命令</span>
          <div v-if="activeProject.start_command" class="command-line"><code>{{ activeProject.start_command }}</code><button class="icon-btn" @click="copyCommand(activeProject.start_command)"><Copy :size="14" /></button></div>
          <small v-else>暂未登记启动命令</small>
        </div>
        <div class="local-detail-tech"><span v-for="tech in activeProject.tech_stack" :key="tech">{{ tech }}</span></div>
        <div class="local-detail-actions">
          <button class="secondary-btn" @click="check(activeProject)"><RefreshCw :size="15" /> 检测服务</button>
          <button class="primary-btn" :disabled="!activeProject.default_url" @click="open(activeProject)"><Play :size="15" fill="currentColor" /> 打开项目</button>
        </div>
        <p class="local-agent-note"><Code2 :size="14" /> 本版本仅登记启动命令，不直接执行 Shell 命令。</p>
      </aside>
    </div>
  </div>
</template>
