<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Activity, ArrowLeftToLine, ArrowRightToLine, Boxes, ChevronDown,
  Command, FolderKanban, Gauge, HardDrive, Heart, Menu, MonitorDot, PanelLeftClose,
  PanelLeftOpen, Plus, Radar, Search, Settings, Sparkles, Tag, X, Clock3,
} from 'lucide-vue-next'
import { useSessionStore } from '../stores/session'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const collapsed = ref(localStorage.getItem('hub-sidebar') === 'collapsed')
const mobileOpen = ref(false)
const searchOpen = ref(false)
const search = ref('')
const commandOpen = ref(false)
const commandSearch = ref('')
let commandInput: HTMLInputElement | null = null

const nav = computed(() => [
  {
    label: '工作空间',
    items: [
      { label: '工作台', to: '/dashboard', icon: Gauge },
      { label: '全部项目', to: '/projects', icon: Boxes },
      { label: '项目浏览器', to: '/workspace', icon: MonitorDot },
      { label: '我的收藏', to: '/projects/favorites', icon: Heart },
      { label: '最近访问', to: '/projects/recent', icon: Clock3 },
    ],
  },
  {
    label: '项目管理',
    items: [
      { label: '项目分类', to: '/categories', icon: FolderKanban },
      { label: '标签管理', to: '/tags', icon: Tag },
      { label: '本地项目', to: '/local-projects', icon: HardDrive },
      { label: '运行监控', to: '/monitoring', icon: Radar },
      { label: '资源中心', to: '/resources', icon: Activity },
      { label: '项目动态', to: '/activity', icon: Sparkles },
    ],
  },
])

const title = computed(() => String(route.meta.title ?? 'Project Hub'))
const commandItems = [
  { name: '工作台', to: '/dashboard', icon: Gauge },
  { name: '全部项目', to: '/projects', icon: Boxes },
  { name: '项目浏览器', to: '/workspace', icon: MonitorDot },
  { name: '运行监控', to: '/monitoring', icon: Radar },
  { name: '标签管理', to: '/tags', icon: Tag },
  { name: '新建项目', to: '/projects/create', icon: Plus },
]
const filteredCommands = computed(() => {
  const query = commandSearch.value.trim().toLowerCase()
  return query ? commandItems.filter((item) => item.name.toLowerCase().includes(query)) : commandItems
})
const isActive = (to: string) => to === '/projects'
  ? route.path === '/projects' || /^\/projects\/\d+/.test(route.path)
  : route.path === to || route.path.startsWith(`${to}/`)

function toggleSidebar() {
  collapsed.value = !collapsed.value
  localStorage.setItem('hub-sidebar', collapsed.value ? 'collapsed' : 'expanded')
}

function navigate(path: string) {
  mobileOpen.value = false
  commandOpen.value = false
  commandSearch.value = ''
  router.push(path)
}

async function openCommandPalette() {
  commandSearch.value = ''
  commandOpen.value = true
  await nextTick()
  commandInput?.focus()
}

function closeCommandPalette() {
  commandOpen.value = false
  commandSearch.value = ''
}

function runFirstCommand() {
  const first = filteredCommands.value[0]
  if (first) navigate(first.to)
}

async function submitSearch() {
  if (!search.value.trim()) return
  searchOpen.value = false
  await router.push({ path: '/projects', query: { search: search.value.trim() } })
}

function onGlobalKey(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (commandOpen.value) closeCommandPalette()
    else void openCommandPalette()
  }
  if (event.key === 'Escape') {
    if (commandOpen.value) closeCommandPalette()
    if (searchOpen.value) searchOpen.value = false
  }
}

async function signOut() {
  await session.logout()
  router.push('/login')
}

onMounted(() => window.addEventListener('keydown', onGlobalKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey))
</script>

<template>
  <div class="app-shell" :class="{ 'sidebar-is-collapsed': collapsed }" :data-page="route.name">
    <div v-if="mobileOpen" class="mobile-overlay" @click="mobileOpen = false" />
    <aside class="sidebar" :class="{ 'mobile-open': mobileOpen }">
      <div class="brand-row">
        <button class="brand" @click="navigate('/dashboard')">
          <span class="brand-symbol"><span /><span /></span>
          <span class="brand-copy">
            <strong>PROJECT HUB</strong>
            <small>Personal workspace</small>
          </span>
        </button>
        <button class="icon-btn mobile-close" @click="mobileOpen = false"><X :size="18" /></button>
      </div>

      <button class="quick-add" @click="navigate('/projects/create')">
        <Plus :size="16" />
        <span>新建项目</span>
        <kbd>N</kbd>
      </button>

      <nav class="main-nav">
        <div v-for="group in nav" :key="group.label" class="nav-group">
          <span class="nav-label">{{ group.label }}</span>
          <RouterLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            class="nav-item"
            :class="{ active: isActive(item.to) }"
            :title="collapsed ? item.label : undefined"
            @click="mobileOpen = false"
          >
            <component :is="item.icon" :size="17" :stroke-width="1.8" />
            <span>{{ item.label }}</span>
          </RouterLink>
        </div>
      </nav>

      <div class="sidebar-footer">
        <button class="nav-item" :class="{ active: route.path === '/settings' }" @click="navigate('/settings')">
          <Settings :size="17" :stroke-width="1.8" />
          <span>系统设置</span>
        </button>
        <div class="profile-box">
          <span class="avatar">{{ session.user?.name?.charAt(0) ?? 'U' }}</span>
          <div class="profile-copy">
            <strong>{{ session.user?.name }}</strong>
            <span>Owner</span>
          </div>
          <button class="icon-btn profile-more" @click="signOut" title="退出登录">
            <ArrowLeftToLine :size="15" />
          </button>
        </div>
        <button class="collapse-btn" @click="toggleSidebar">
          <PanelLeftOpen v-if="collapsed" :size="16" />
          <PanelLeftClose v-else :size="16" />
          <span>收起侧边栏</span>
        </button>
      </div>
    </aside>

    <main class="main-area">
      <header class="topbar">
        <div class="topbar-start">
          <button class="icon-btn mobile-menu" aria-label="打开导航" :aria-expanded="mobileOpen" @click="mobileOpen = true"><Menu :size="20" /></button>
          <span class="topbar-title">{{ title }}</span>
        </div>
        <div class="topbar-tools">
          <label class="header-search">
            <Search :size="16" />
            <input
              v-model="search"
              placeholder="搜索项目、技术栈..."
              @focus="searchOpen = true"
              @keyup.enter="submitSearch"
            />
            <kbd>Ctrl K</kbd>
          </label>
          <button class="command-trigger" title="快捷命令" @click="openCommandPalette">
            <Command :size="16" />
          </button>
          <button class="profile-menu-trigger" title="退出登录" @click="signOut">
            <span class="avatar avatar-small">{{ session.user?.name?.charAt(0) ?? 'U' }}</span>
            <span class="topbar-user">{{ session.user?.name }}</span>
            <ChevronDown :size="14" class="topbar-chevron" />
          </button>
        </div>
      </header>

      <div class="content-scroll">
        <RouterView v-slot="{ Component }">
          <Transition name="page" mode="out-in">
            <component :is="Component" :key="`${route.path}${route.fullPath.includes('?') ? route.fullPath.slice(route.path.length) : ''}`" />
          </Transition>
        </RouterView>
      </div>
    </main>

    <Transition name="modal">
      <div v-if="commandOpen" class="modal-backdrop command-backdrop" @click.self="closeCommandPalette">
        <section class="command-palette">
          <div class="command-search">
            <Search :size="18" />
            <input
              ref="commandInput"
              v-model="commandSearch"
              placeholder="输入页面或操作..."
              @keydown.enter.prevent="runFirstCommand"
            />
            <kbd>ESC</kbd>
          </div>
          <span class="command-label">快速前往</span>
          <button v-for="item in filteredCommands" :key="item.to" class="command-item" @click="navigate(item.to)">
            <component :is="item.icon" :size="17" />
            <span>{{ item.name }}</span>
            <ArrowRightToLine :size="14" />
          </button>
          <div v-if="!filteredCommands.length" class="inline-empty">没有匹配的页面或操作</div>
        </section>
      </div>
    </Transition>

    <Transition name="modal">
      <div v-if="searchOpen" class="search-panel">
        <div class="search-panel-copy">
          <Search :size="16" />
          <span>按项目名称、标签或技术栈搜索</span>
        </div>
        <button @click="submitSearch">查看全部结果 <span>↵</span></button>
        <button class="icon-btn" @click="searchOpen = false"><X :size="16" /></button>
      </div>
    </Transition>
  </div>
</template>
