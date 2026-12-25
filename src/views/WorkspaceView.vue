<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight,
  CircleAlert, Clock3, ExternalLink, FolderKanban, Home, LayoutGrid, LoaderCircle,
  Maximize2, Menu, Minimize2, MoreHorizontal, PanelLeftOpen, PanelRightClose,
  PanelRightOpen, Plus, RefreshCw, Search, ShieldCheck, SquareArrowOutUpRight, X,
} from 'lucide-vue-next'
import { api } from '../api'
import { useSessionStore } from '../stores/session'
import { useToastStore } from '../stores/toast'
import type { Category, Project } from '../types'
import ProjectMark from '../components/ProjectMark.vue'
import StatusBadge from '../components/StatusBadge.vue'

interface WorkspaceTab {
  project: Project
  key: number
  history: string[]
  historyIndex: number
}

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const toast = useToastStore()
const projects = ref<Project[]>([])
const categories = ref<Category[]>([])
const tabs = ref<WorkspaceTab[]>([])
const activeId = ref<number | null>(null)
const loading = ref(true)
const loadingFrame = ref(false)
const panelOpen = ref(true)
const navigatorOpen = ref(true)
const pickerOpen = ref(false)
const pickerSearch = ref('')
const loadingProjectId = ref<number | null>(null)
const pickerIndex = ref(0)
const iframeKey = ref(0)
let nextTabKey = 1

const activeTab = computed(() => tabs.value.find((tab) => tab.project.id === activeId.value) ?? null)
const currentUrl = computed(() => activeTab.value?.history[activeTab.value.historyIndex] ?? '')
const addressDraft = ref('')
const canGoBack = computed(() => Boolean(activeTab.value && activeTab.value.historyIndex > 0))
const canGoForward = computed(() => Boolean(activeTab.value && activeTab.value.historyIndex < activeTab.value.history.length - 1))
const filteredProjects = computed(() => projects.value.filter((project) => {
  const value = pickerSearch.value.toLowerCase()
  return !value || project.name.toLowerCase().includes(value) || project.tech_stack.join(' ').toLowerCase().includes(value)
}))
const favorites = computed(() => projects.value.filter((project) => project.favorite).slice(0, 4))
const recentlyOpened = computed(() => projects.value.filter((project) => project.last_opened_at).slice(0, 4))
const canEmbed = computed(() => activeTab.value && activeTab.value.project.embed_mode === 'AUTO' && Boolean(currentUrl.value))
const focusActive = computed(() => Boolean(canEmbed.value && !navigatorOpen.value && !panelOpen.value))
const isLocalUrl = computed(() => {
  try {
    return ['localhost', '127.0.0.1'].includes(new URL(currentUrl.value).hostname)
  } catch {
    return false
  }
})
watch(filteredProjects, () => { pickerIndex.value = 0 })
watch(currentUrl, (value) => { addressDraft.value = value }, { immediate: true })

async function load() {
  try {
    ;[projects.value, categories.value] = await Promise.all([api.projects(), api.categories()])
    const requested = Number(route.params.id)
    if (requested) await openProject(requested)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '浏览器加载失败', 'error')
  } finally {
    loading.value = false
  }
}

async function openProject(id: number) {
  const existing = tabs.value.find((tab) => tab.project.id === id)
  if (existing) {
    activeId.value = id
    pickerOpen.value = false
    router.replace(`/workspace/${id}`)
    return
  }
  loadingProjectId.value = id
  try {
    const project = await api.project(id)
    const tab: WorkspaceTab = {
      project,
      key: nextTabKey++,
      history: project.default_url ? [project.default_url] : [],
      historyIndex: 0,
    }
    tabs.value.push(tab)
    activeId.value = id
    pickerOpen.value = false
    if (project.embed_mode === 'AUTO' && project.default_url && window.innerWidth <= 1600) panelOpen.value = false
    router.replace(`/workspace/${id}`)
    if (project.default_url) {
      try {
        await api.openProject(project.id)
      } catch (error) {
        toast.show(error instanceof Error ? error.message : '访问记录保存失败', 'info')
      }
    }
    loadingFrame.value = Boolean(project.default_url)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '无法打开项目', 'error')
  } finally {
    loadingProjectId.value = null
  }
}

function closeTab(id: number) {
  const position = tabs.value.findIndex((tab) => tab.project.id === id)
  tabs.value = tabs.value.filter((tab) => tab.project.id !== id)
  if (activeId.value === id) {
    const replacement = tabs.value[Math.max(0, position - 1)]
    activeId.value = replacement?.project.id ?? null
    router.replace(replacement ? `/workspace/${replacement.project.id}` : '/workspace')
  }
}

function selectTab(id: number) {
  activeId.value = id
  router.replace(`/workspace/${id}`)
}

function refresh() {
  if (!activeTab.value) return
  if (!currentUrl.value) {
    toast.show('该项目尚未配置访问地址', 'info')
    return
  }
  loadingFrame.value = true
  iframeKey.value++
}

function historyMove(direction: -1 | 1) {
  if (!activeTab.value) return
  const next = activeTab.value.historyIndex + direction
  if (next < 0 || next >= activeTab.value.history.length) return
  activeTab.value.historyIndex = next
  refresh()
}

function externalOpen() {
  if (!currentUrl.value) return
  const popup = window.open(currentUrl.value, '_blank', 'noopener,noreferrer')
  if (!popup) toast.show('浏览器阻止了新窗口，请允许弹出窗口后重试', 'error')
}

function focusSides() {
  navigatorOpen.value = false
  panelOpen.value = false
}

function toggleFocusMode() {
  if (focusActive.value) {
    focusSides()
    navigatorOpen.value = true
    panelOpen.value = window.innerWidth > 1200
  } else {
    focusSides()
  }
}

async function toggleFavorite() {
  if (!activeTab.value) return
  try {
    const updated = await api.favorite(activeTab.value.project.id)
    activeTab.value.project.favorite = updated.favorite
    const project = projects.value.find((item) => item.id === updated.id)
    if (project) project.favorite = updated.favorite
    toast.show(updated.favorite ? '已加入收藏' : '已取消收藏')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '收藏状态更新失败', 'error')
  }
}

async function checkActive() {
  if (!activeTab.value) return
  try {
    const result = await api.check(activeTab.value.project.id)
    activeTab.value.project.status = result.status as Project['status']
    activeTab.value.project.response_time = result.response_time
    const updated = { ...activeTab.value.project, status: result.status as Project['status'] }
    activeTab.value.project = updated
    const project = projects.value.find((item) => item.id === updated.id)
    if (project) Object.assign(project, updated)
    toast.show(result.detail ?? (result.status === 'RUNNING' ? '项目访问正常' : '项目暂时无法访问'), result.status === 'RUNNING' ? 'success' : 'error')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '健康检查失败', 'error')
  }
}

function goHome() {
  router.push('/dashboard')
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
    else await document.exitFullscreen()
  } catch {
    toast.show('当前浏览器无法切换全屏模式', 'error')
  }
}

function navigateAddress() {
  const value = addressDraft.value.trim()
  if (!value) return
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error()
    if (!activeTab.value) return
    activeTab.value.history = activeTab.value.history.slice(0, activeTab.value.historyIndex + 1)
    activeTab.value.history.push(url.href)
    activeTab.value.historyIndex = activeTab.value.history.length - 1
    addressDraft.value = url.href
    loadingFrame.value = true
    iframeKey.value++
  } catch {
    toast.show('请输入有效的 HTTP 或 HTTPS 地址', 'error')
    addressDraft.value = currentUrl.value
  }
}

function openPicker() {
  pickerSearch.value = ''
  pickerIndex.value = 0
  pickerOpen.value = true
  nextTick(() => document.querySelector<HTMLInputElement>('.picker-search input')?.focus())
}

function handlePickerKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    pickerOpen.value = false
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    pickerIndex.value = Math.min(pickerIndex.value + 1, filteredProjects.value.length - 1)
    document.querySelectorAll<HTMLElement>('.picker-content > button')[pickerIndex.value]?.scrollIntoView({ block: 'nearest' })
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    pickerIndex.value = Math.max(pickerIndex.value - 1, 0)
    document.querySelectorAll<HTMLElement>('.picker-content > button')[pickerIndex.value]?.scrollIntoView({ block: 'nearest' })
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    const project = filteredProjects.value[pickerIndex.value]
    if (project) void openProject(project.id)
  }
}

function onShortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    openPicker()
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'w' && activeId.value) {
    event.preventDefault()
    closeTab(activeId.value)
  }
}

watch(() => route.params.id, async (value) => {
  const id = Number(value)
  if (!id || id === activeId.value) return
  await openProject(id)
})

onMounted(() => {
  load()
  window.addEventListener('keydown', onShortcut)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onShortcut)
})
</script>

<template>
  <div class="workspace-page" :class="{ 'nav-collapsed': !navigatorOpen }">
    <header class="workspace-topbar">
      <div class="workspace-brand">
        <button class="brand" @click="goHome">
          <span class="brand-symbol"><span /><span /></span>
          <span class="brand-copy"><strong>PROJECT HUB</strong><small>Workspace</small></span>
        </button>
        <button class="icon-btn workspace-home" title="返回工作台" @click="goHome"><Home :size="17" /></button>
      </div>
      <div class="workspace-tab-strip">
        <div class="workspace-tabs">
          <div
            v-for="tab in tabs"
            :key="tab.key"
            class="workspace-tab"
            :class="{ active: tab.project.id === activeId }"
            :title="tab.project.name"
            role="button"
            tabindex="0"
            @click="selectTab(tab.project.id)"
            @keydown.enter="selectTab(tab.project.id)"
          >
            <ProjectMark :project="tab.project" size="tab" />
            <span>{{ tab.project.name }}</span>
            <i v-if="tab.project.status === 'RUNNING'" class="tab-live" />
            <button class="tab-close" @click.stop="closeTab(tab.project.id)"><X :size="12" /></button>
          </div>
          <button class="new-tab-btn" title="打开项目" @click="openPicker"><Plus :size="16" /></button>
        </div>
      </div>
      <div class="workspace-user">
        <span class="avatar avatar-small">{{ session.user?.name?.charAt(0) }}</span>
        <button class="icon-btn" title="全屏" @click="toggleFullscreen"><Maximize2 :size="16" /></button>
      </div>
    </header>

    <div v-if="tabs.length" class="addressbar">
      <div class="nav-buttons">
        <button class="icon-btn" title="后退" :disabled="!canGoBack" @click="historyMove(-1)"><ArrowLeft :size="17" /></button>
        <button class="icon-btn" title="前进" :disabled="!canGoForward" @click="historyMove(1)"><ArrowRight :size="17" /></button>
        <button class="icon-btn" title="刷新" :disabled="!currentUrl" @click="refresh"><RefreshCw :size="16" :class="{ spin: loadingFrame }" /></button>
      </div>
      <form class="address-input" @submit.prevent="navigateAddress">
        <ShieldCheck v-if="currentUrl.startsWith('https')" :size="14" />
        <CircleAlert v-else :size="14" />
        <input v-model="addressDraft" aria-label="项目地址" spellcheck="false" :placeholder="currentUrl ? '' : '尚未配置访问地址'" />
      </form>
      <button
        v-if="canEmbed"
        class="workspace-focus-toggle"
        :class="{ active: focusActive }"
        :title="focusActive ? '退出专注预览' : '专注预览：收起两侧面板'"
        @click="toggleFocusMode"
      >
        <Minimize2 v-if="focusActive" :size="15" />
        <Maximize2 v-else :size="15" />
        <span>{{ focusActive ? '退出专注' : '专注预览' }}</span>
      </button>
      <button class="icon-btn" :disabled="!currentUrl" title="新窗口打开" @click="externalOpen"><SquareArrowOutUpRight :size="16" /></button>
      <button class="icon-btn" title="项目面板" @click="panelOpen = !panelOpen"><PanelRightOpen v-if="!panelOpen" :size="17" /><PanelRightClose v-else :size="17" /></button>
    </div>

    <div v-if="loading" class="workspace-loading">
      <LoaderCircle :size="28" class="spin" />
      <span>正在准备项目浏览器</span>
    </div>
    <div v-else-if="!tabs.length" class="workspace-empty" :class="{ 'picker-visible': pickerOpen }">
      <button class="workspace-collapse-control" @click="navigatorOpen = !navigatorOpen">
        <ChevronLeft v-if="navigatorOpen" :size="15" /><ChevronRight v-else :size="15" />
      </button>
      <div class="workspace-welcome">
        <span class="workspace-welcome-icon"><LayoutGrid :size="24" /></span>
        <span class="overline">PROJECT WORKSPACE</span>
        <h1>从一个项目开始。</h1>
        <p>打开项目后，可以在这里切换、检查与访问你的全部应用。</p>
        <button class="primary-btn" @click="openPicker"><Plus :size="17" /> 打开项目</button>
      </div>
      <div class="workspace-hints">
        <span><kbd>Ctrl</kbd><kbd>K</kbd> 打开项目选择器</span>
        <span><kbd>Ctrl</kbd><kbd>W</kbd> 关闭当前标签</span>
      </div>
    </div>
    <div v-else class="workspace-body" :class="{ 'focus-mode': focusActive }">
      <button
        v-if="focusActive"
        class="workspace-focus-exit"
        title="退出专注预览"
        aria-label="退出专注预览"
        tabindex="0"
        @click="toggleFocusMode"
      >
        <PanelLeftOpen :size="14" />
        <span>退出专注</span>
      </button>
      <aside v-if="navigatorOpen" class="workspace-nav">
        <div class="workspace-nav-heading">
          <span>项目</span>
          <button class="icon-btn" @click="navigatorOpen = false"><ChevronLeft :size="15" /></button>
        </div>
        <button class="workspace-add-project" @click="openPicker"><Search :size="15" /><span>查找项目</span><kbd>Ctrl K</kbd></button>
        <div class="workspace-nav-list">
          <span class="workspace-nav-label">收藏</span>
          <button
            v-for="project in favorites"
            :key="project.id"
            :class="{ active: activeId === project.id }"
            @click="openProject(project.id)"
          >
            <ProjectMark :project="project" size="tab" />
            <span><strong>{{ project.name }}</strong><small>{{ project.category_name }}</small></span>
            <i :class="`source-dot status-${project.status.toLowerCase()}`" />
          </button>
          <span class="workspace-nav-label second">最近访问</span>
          <button
            v-for="project in recentlyOpened"
            :key="`recent-${project.id}`"
            :class="{ active: activeId === project.id }"
            @click="openProject(project.id)"
          >
            <ProjectMark :project="project" size="tab" />
            <span><strong>{{ project.name }}</strong><small>{{ project.category_name }}</small></span>
            <i :class="`source-dot status-${project.status.toLowerCase()}`" />
          </button>
        </div>
        <div class="workspace-nav-footer">
          <button @click="router.push('/projects')"><FolderKanban :size="15" /> 全部项目</button>
          <button @click="router.push('/monitoring')"><Clock3 :size="15" /> 运行监控</button>
        </div>
      </aside>
      <button v-else class="workspace-collapse-control" @click="navigatorOpen = true"><ChevronRight :size="15" /></button>

      <main class="workspace-canvas">
        <div v-if="loadingProjectId" class="workspace-loading">
          <LoaderCircle :size="28" class="spin" /><span>正在连接项目</span>
        </div>
        <template v-else-if="activeTab">
          <div v-if="!currentUrl" class="workspace-no-url">
            <span><CircleAlert :size="24" /></span>
            <h2>尚未配置访问地址</h2>
            <p>编辑项目并添加本地或服务器访问地址，即可在这里打开。</p>
            <button class="primary-btn" @click="router.push(`/projects/${activeTab.project.id}/edit`)">配置地址</button>
          </div>
          <div v-else-if="!canEmbed" class="workspace-no-embed">
            <span><ExternalLink :size="24" /></span>
            <h2>此项目在新窗口打开</h2>
            <p>当前项目已设置为在新窗口访问。你可以继续使用外部浏览器，项目状态仍会保留在这里。</p>
            <button class="primary-btn" @click="externalOpen"><ArrowUpRight :size="16" /> 打开 {{ activeTab.project.name }}</button>
          </div>
          <div v-else class="frame-wrap">
            <div v-if="loadingFrame" class="frame-loader">
              <LoaderCircle :size="24" class="spin" />
              <span>正在加载 {{ activeTab.project.name }}</span>
            </div>
            <iframe
              :key="`${activeTab.key}-${iframeKey}`"
              :src="currentUrl"
              :title="activeTab.project.name"
              sandbox="allow-forms allow-modals allow-popups allow-same-origin allow-scripts"
              referrerpolicy="no-referrer"
              @load="loadingFrame = false"
            />
            <div v-if="!focusActive" class="embed-note">
              <span><CircleAlert :size="13" /> 若页面空白，目标站点可能禁止内嵌访问</span>
              <button @click="externalOpen">新窗口打开 <ExternalLink :size="12" /></button>
            </div>
          </div>
        </template>
      </main>

      <aside v-if="panelOpen && activeTab" class="workspace-inspector">
        <div class="inspector-heading">
          <span>项目信息</span>
          <button class="icon-btn" @click="panelOpen = false"><X :size="15" /></button>
        </div>
        <div class="inspector-project">
          <ProjectMark :project="activeTab.project" size="lg" />
          <h2>{{ activeTab.project.name }}</h2>
          <span>{{ activeTab.project.project_code }}</span>
          <StatusBadge :status="activeTab.project.status" />
        </div>
        <p class="inspector-description">{{ activeTab.project.description }}</p>
        <div class="inspector-actions">
          <button @click="toggleFavorite"><HeartIcon :active="activeTab.project.favorite" />{{ activeTab.project.favorite ? '已收藏' : '收藏' }}</button>
          <button @click="checkActive"><RefreshCw :size="15" />检测状态</button>
          <button @click="externalOpen"><ExternalLink :size="15" />新窗口</button>
        </div>
        <div class="inspector-section">
          <span>访问信息</span>
          <div class="inspector-field"><small>来源</small><strong>{{ activeTab.project.source_type === 'LOCAL' ? '本地项目' : '服务器项目' }}</strong></div>
          <div class="inspector-field"><small>环境</small><strong>{{ activeTab.project.environment }}</strong></div>
          <div class="inspector-field"><small>响应时间</small><strong>{{ activeTab.project.response_time ? `${activeTab.project.response_time} ms` : '—' }}</strong></div>
        </div>
        <div class="inspector-section">
          <span>技术栈</span>
          <div class="inspector-tech"><span v-for="tech in activeTab.project.tech_stack" :key="tech">{{ tech }}</span></div>
        </div>
        <button class="inspector-detail-link" @click="router.push(`/projects/${activeTab.project.id}`)">查看项目详情 <ArrowRight :size="14" /></button>
      </aside>
    </div>

    <Transition name="modal">
      <div v-if="pickerOpen" class="modal-backdrop workspace-picker-backdrop" @click.self="pickerOpen = false">
        <section class="workspace-picker">
          <div class="picker-search">
            <Search :size="18" />
            <input v-model="pickerSearch" autofocus placeholder="搜索要打开的项目..." @keydown="handlePickerKey" />
            <button class="icon-btn" @click="pickerOpen = false"><X :size="17" /></button>
          </div>
          <div class="picker-content">
            <span class="command-label">项目</span>
            <button
              v-for="(project, index) in filteredProjects"
              :key="project.id"
              :class="{ active: pickerIndex === index }"
              @mouseenter="pickerIndex = index"
              @click="openProject(project.id)"
            >
              <ProjectMark :project="project" />
              <span><strong>{{ project.name }}</strong><small>{{ project.description }}</small></span>
              <StatusBadge :status="project.status" compact />
              <LoaderCircle v-if="loadingProjectId === project.id" :size="16" class="spin" />
            </button>
            <div v-if="!filteredProjects.length" class="inline-empty">没有匹配的项目</div>
          </div>
          <footer><span><kbd>↵</kbd> 打开</span><span><kbd>ESC</kbd> 关闭</span></footer>
        </section>
      </div>
    </Transition>
  </div>
</template>

<script lang="ts">
import { Heart } from 'lucide-vue-next'
const HeartIcon = Heart
</script>
