<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowRight, ArrowUpDown, Check, ChevronDown, Grid2X2, LayoutList, List, Plus, Search,
  SlidersHorizontal, X,
} from 'lucide-vue-next'
import { api } from '../api'
import { useSessionStore } from '../stores/session'
import { useToastStore } from '../stores/toast'
import type { Category, Project, Tag } from '../types'
import ProjectCard from '../components/ProjectCard.vue'
import ProjectMark from '../components/ProjectMark.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'

const route = useRoute()
const router = useRouter()
const toast = useToastStore()
const session = useSessionStore()
const projects = ref<Project[]>([])
const categories = ref<Category[]>([])
const tags = ref<Tag[]>([])
const tagMenuOpen = ref(false)
const parseTagIds = (value: unknown) => String(value ?? '').split(',')
  .map(Number).filter((id) => Number.isInteger(id) && id > 0)
const selectedTagIds = ref<number[]>(parseTagIds(route.query.tags))
const loading = ref(true)
const savedView = localStorage.getItem('hub-project-view')
const view = ref<'grid' | 'list' | 'compact'>(
  ['grid', 'list', 'compact'].includes(savedView ?? '') ? savedView as 'grid' | 'list' | 'compact' : 'grid',
)
const search = ref(String(route.query.search ?? ''))
const status = ref(String(route.query.status ?? ''))
const source = ref(String(route.query.source ?? ''))
const category = ref(String(route.query.category ?? ''))
const savedSort = localStorage.getItem('hub-project-sort')
const sortBy = ref(['updated', 'name', 'status'].includes(savedSort ?? '') ? savedSort! : 'updated')

const context = computed(() => {
  if (route.name === 'favorites') return { label: '我的收藏', title: '我的收藏', description: '集中查看你标记为重要的项目。', favorite: 'true', archive: 'false' }
  if (route.name === 'recent') return { label: '最近访问', title: '最近访问', description: '从上次离开的地方继续。', recent: 'true', archive: 'false' }
  if (route.name === 'archive') return { label: '项目归档', title: '项目归档', description: '已归档的项目不会出现在主要列表中。', archive: 'true' }
  return { label: '全部项目', title: '全部项目', description: '浏览、搜索和管理你的项目集合。', archive: 'false' }
})

const visibleProjects = computed(() => {
  const result = [...projects.value]
  if (sortBy.value === 'name') result.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  if (sortBy.value === 'status') {
    const statusOrder = ['UNREACHABLE', 'STOPPED', 'RUNNING', 'UNKNOWN', 'MAINTENANCE', 'ARCHIVED']
    result.sort((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status))
  }
  return result
})

const activeFilters = computed(() => [
  status.value ? { key: 'status', label: status.value === 'RUNNING' ? '运行中' : '无法访问' } : null,
  source.value ? { key: 'source', label: source.value === 'LOCAL' ? '本地项目' : '服务器项目' } : null,
  category.value ? { key: 'category', label: categories.value.find(c => c.id === Number(category.value))?.name ?? '分类' } : null,
  ...selectedTagIds.value.map((id) => ({
    key: `tag-${id}`,
    label: tags.value.find((tag) => tag.id === id)?.name ?? `标签 #${id}`,
  })),
].filter(Boolean) as { key: string; label: string }[])

async function load() {
  loading.value = true
  try {
    const params: Record<string, string> = {
      archive: context.value.archive ?? 'false',
      ...(context.value.favorite ? { favorite: 'true' } : {}),
      ...(context.value.recent ? { recent: 'true' } : {}),
      ...(search.value ? { search: search.value } : {}),
      ...(status.value ? { status: status.value } : {}),
      ...(source.value ? { source: source.value } : {}),
      ...(category.value ? { category: category.value } : {}),
      ...(selectedTagIds.value.length ? { tags: selectedTagIds.value.join(',') } : {}),
    }
    projects.value = await api.projects(params)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目列表加载失败', 'error')
  } finally {
    loading.value = false
  }
}

function setView(value: 'grid' | 'list' | 'compact') {
  view.value = value
  localStorage.setItem('hub-project-view', value)
  if (session.user) {
    session.user = { ...session.user, preferences: { ...session.user.preferences, projectView: value } }
  }
}

function setSort() {
  localStorage.setItem('hub-project-sort', sortBy.value)
  if (session.user) {
    session.user = {
      ...session.user,
      preferences: { ...session.user.preferences, sorting: sortBy.value as 'updated' | 'name' | 'status' },
    }
  }
}

function removeFilter(key: string) {
  if (key === 'status') status.value = ''
  if (key === 'source') source.value = ''
  if (key === 'category') category.value = ''
  if (key.startsWith('tag-')) toggleTag(Number(key.slice(4)))
}

function toggleTag(id: number) {
  selectedTagIds.value = selectedTagIds.value.includes(id)
    ? selectedTagIds.value.filter((tagId) => tagId !== id)
    : [...selectedTagIds.value, id]
}

function closeTagMenu(event: MouseEvent) {
  if (!(event.target as Element).closest('.tag-filter-wrap')) tagMenuOpen.value = false
}

async function favorite(project: Project) {
  try {
    const updated = await api.favorite(project.id)
    if (route.name === 'favorites' && !updated.favorite) {
      projects.value = projects.value.filter((item) => item.id !== project.id)
    } else {
      project.favorite = updated.favorite
    }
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

let searchTimer: ReturnType<typeof setTimeout>
watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(load, 250)
})
watch([status, source, category, selectedTagIds], load, { deep: true })
watch(() => route.name, () => {
  search.value = String(route.query.search ?? '')
  status.value = String(route.query.status ?? '')
  source.value = String(route.query.source ?? '')
  category.value = String(route.query.category ?? '')
  selectedTagIds.value = parseTagIds(route.query.tags)
  load()
})

onMounted(async () => {
  document.addEventListener('click', closeTagMenu)
  try {
    ;[categories.value, tags.value] = await Promise.all([api.categories(), api.tags()])
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目分类加载失败', 'error')
  }
  await load()
})
onBeforeUnmount(() => {
  clearTimeout(searchTimer)
  document.removeEventListener('click', closeTagMenu)
})
</script>

<template>
  <div class="page projects-page">
    <header class="page-heading">
      <div>
        <span class="page-eyebrow">{{ context.label }}</span>
        <h1>{{ context.title }}</h1>
        <p>{{ context.description }}</p>
      </div>
      <button v-if="route.name !== 'archive'" class="primary-btn" @click="router.push('/projects/create')">
        <Plus :size="17" /> 新建项目
      </button>
    </header>

    <div class="project-toolbar">
      <label class="search-control">
        <Search :size="17" />
        <input v-model="search" placeholder="搜索项目名称、标签或技术栈" />
        <button v-if="search" class="icon-btn" @click="search = ''"><X :size="14" /></button>
        <kbd>/</kbd>
      </label>
      <div class="toolbar-divider" />
      <label class="select-control">
        <SlidersHorizontal :size="15" />
        <select v-model="status">
          <option value="">全部状态</option>
          <option value="RUNNING">运行中</option>
          <option value="STOPPED">已停止</option>
          <option value="UNREACHABLE">无法访问</option>
          <option value="UNKNOWN">未检测</option>
        </select>
        <ChevronDown :size="14" />
      </label>
      <div class="tag-filter-wrap">
        <button class="select-control tag-filter-trigger" :class="{ active: selectedTagIds.length }" @click="tagMenuOpen = !tagMenuOpen">
          <span class="tag-filter-dot" />标签{{ selectedTagIds.length ? ` · ${selectedTagIds.length}` : '' }}
          <ChevronDown :size="14" />
        </button>
        <div v-if="tagMenuOpen" class="tag-filter-menu surface">
          <button
            v-for="tag in tags"
            :key="tag.id"
            :class="{ selected: selectedTagIds.includes(tag.id) }"
            @click="toggleTag(tag.id)"
          >
            <i :style="{ background: tag.color }" />{{ tag.name }}<span>{{ tag.project_count }}</span><Check v-if="selectedTagIds.includes(tag.id)" :size="14" />
          </button>
          <span v-if="!tags.length" class="inline-empty">暂无标签</span>
          <button v-if="selectedTagIds.length" class="clear-tag-filter" @click="selectedTagIds = []">清除全部标签</button>
        </div>
      </div>
      <label class="select-control">
        <select v-model="source">
          <option value="">全部来源</option>
          <option value="LOCAL">本地项目</option>
          <option value="SERVER">服务器项目</option>
          <option value="EXTERNAL">外部托管</option>
        </select>
        <ChevronDown :size="14" />
      </label>
      <label class="select-control">
        <select v-model="category">
          <option value="">全部分类</option>
          <option v-for="item in categories" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
        <ChevronDown :size="14" />
      </label>
      <div class="view-switcher">
        <button :class="{ active: view === 'grid' }" title="卡片视图" @click="setView('grid')"><Grid2X2 :size="16" /></button>
        <button :class="{ active: view === 'list' }" title="列表视图" @click="setView('list')"><LayoutList :size="16" /></button>
        <button :class="{ active: view === 'compact' }" title="紧凑视图" @click="setView('compact')"><List :size="16" /></button>
      </div>
    </div>

    <div class="results-row">
      <div class="results-info">
        <span>共 <b>{{ projects.length }}</b> 个项目</span>
        <button v-for="item in activeFilters" :key="item.key" class="filter-chip" @click="removeFilter(item.key)">
          {{ item.label }} <X :size="12" />
        </button>
      </div>
      <label class="sort-control">
        <ArrowUpDown :size="14" />
        <select v-model="sortBy" @change="setSort">
          <option value="updated">最近更新</option>
          <option value="name">项目名称</option>
          <option value="status">运行状态</option>
        </select>
        <ChevronDown :size="13" />
      </label>
    </div>

    <div v-if="loading" :class="view === 'grid' ? 'project-grid' : view === 'list' ? 'project-table surface project-list-skeleton' : 'compact-list surface project-list-skeleton'">
      <template v-if="view === 'grid'">
        <div v-for="i in 6" :key="i" class="skeleton card-skeleton" />
      </template>
      <template v-else>
        <div v-for="i in 7" :key="i" class="skeleton row-skeleton" />
      </template>
    </div>
    <div v-else-if="!projects.length" class="empty-surface">
      <EmptyState
        title="没有找到项目"
        :description="search || activeFilters.length ? '试试调整搜索词或筛选条件。' : '从添加你的第一个项目开始。'"
      >
        <button v-if="!search && !activeFilters.length" class="primary-btn" @click="router.push('/projects/create')">
          <Plus :size="16" /> 新建项目
        </button>
      </EmptyState>
    </div>
    <div v-else-if="view === 'grid'" class="project-grid">
      <ProjectCard
        v-for="project in visibleProjects"
        :key="project.id"
        :project="project"
        @favorite="favorite"
        @open="openProject"
      />
    </div>
    <div v-else-if="view === 'list'" class="project-table surface">
      <div class="project-table-head">
        <span>项目</span><span>分类</span><span>状态</span><span>技术栈</span><span>更新时间</span><span />
      </div>
      <div
        v-for="project in visibleProjects"
        :key="project.id"
        class="project-table-row"
        role="button"
        tabindex="0"
        @click="router.push(`/projects/${project.id}`)"
        @keydown.enter="router.push(`/projects/${project.id}`)"
      >
        <span class="table-project">
          <ProjectMark :project="project" size="sm" />
          <span><strong>{{ project.name }}</strong><small>{{ project.project_code }}</small></span>
        </span>
        <span>{{ project.category_name ?? '未分类' }}</span>
        <span><StatusBadge :status="project.status" compact /></span>
        <span class="table-tech">
          <span v-for="tag in project.tag_details.slice(0, 2)" :key="tag.id" class="table-tag" :style="{ '--tag-color': tag.color }">{{ tag.name }}</span>
          <template v-if="!project.tag_details.length">{{ project.tech_stack.slice(0, 2).join(' · ') }}</template>
        </span>
        <span class="table-muted">{{ new Date(project.updated_at).toLocaleDateString('zh-CN') }}</span>
        <button class="open-inline" title="在浏览器中打开" @click.stop="openProject(project)">打开</button>
      </div>
    </div>
    <div v-else class="compact-list surface">
      <button
        v-for="project in visibleProjects"
        :key="project.id"
        class="compact-row"
        @click="router.push(`/projects/${project.id}`)"
      >
        <ProjectMark :project="project" size="sm" />
        <span class="compact-name"><strong>{{ project.name }}</strong><small>{{ project.project_code }}</small></span>
        <span class="compact-url">{{ project.default_url || '未配置地址' }}</span>
        <StatusBadge :status="project.status" compact />
        <span class="compact-action" :class="{ disabled: !project.default_url }" @click.stop="project.default_url && openProject(project)">
          打开 <ArrowRight :size="13" />
        </span>
      </button>
    </div>
  </div>
</template>
