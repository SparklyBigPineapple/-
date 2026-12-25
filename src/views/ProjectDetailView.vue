<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Archive, ArrowLeft, Check, Clock, Code2, Copy, ExternalLink,
  FileText, Folder, GitBranch, Globe2, Heart, LoaderCircle, MapPin,
  MoreHorizontal, Pencil, Plus, RefreshCw, Server, Tag as TagIcon, Trash2, X,
} from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { Project } from '../types'
import ProjectMark from '../components/ProjectMark.vue'
import StatusBadge from '../components/StatusBadge.vue'

const route = useRoute()
const router = useRouter()
const toast = useToastStore()
const project = ref<Project | null>(null)
const loading = ref(true)
const menuOpen = ref(false)
const deleteOpen = ref(false)
const checking = ref(false)
const resourceOpen = ref(false)
const deleted = ref(false)
const newResource = ref({ title: '', type: 'DOC', url: '' })

const statusText = computed(() => {
  if (project.value?.status === 'RUNNING') return `服务正常 · ${project.value.response_time ?? '—'} ms`
  if (project.value?.status === 'UNREACHABLE') {
    return project.value.checks?.[0]?.detail || '最近一次检测失败'
  }
  return '暂无最近检测'
})

async function load() {
  try {
    project.value = await api.project(String(route.params.id))
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目加载失败', 'error')
  } finally {
    loading.value = false
  }
}

async function toggleFavorite() {
  if (!project.value) return
  try {
    project.value.favorite = (await api.favorite(project.value.id)).favorite
    toast.show(project.value.favorite ? '已加入收藏' : '已取消收藏')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '收藏状态更新失败', 'error')
  }
}

async function openWorkspace() {
  if (!project.value) return
  try {
    await api.openProject(project.value.id)
    await router.push(`/workspace/${project.value.id}`)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目打开失败', 'error')
  }
}

async function check() {
  if (!project.value) return
  checking.value = true
  try {
    const result = await api.check(project.value.id)
    project.value.status = result.status as Project['status']
    project.value.response_time = result.response_time
    project.value.checked_at = result.checked_at ?? new Date().toISOString()
    project.value.checks = [{
      ...result,
      id: result.id ?? -(Date.now()),
      project_id: project.value.id,
      checked_at: project.value.checked_at,
    }, ...(project.value.checks ?? [])].slice(0, 24)
    toast.show(result.detail ?? (result.status === 'RUNNING' ? '健康检查通过' : '项目暂时无法访问'), result.status === 'RUNNING' ? 'success' : 'error')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '健康检查失败', 'error')
  } finally {
    checking.value = false
  }
}

async function archive() {
  if (!project.value) return
  try {
    project.value = { ...project.value, ...(await api.archive(project.value.id)) }
    menuOpen.value = false
    toast.show(project.value.archived ? '项目已归档' : '项目已取消归档')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目归档状态更新失败', 'error')
  }
}

async function remove() {
  if (!project.value) return
  try {
    await api.deleteProject(project.value.id)
    deleted.value = true
    toast.show('项目已删除')
    setTimeout(() => router.push('/projects'), 400)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目删除失败', 'error')
  }
}

async function copyUrl() {
  if (!project.value?.default_url) return
  try {
    await navigator.clipboard.writeText(project.value.default_url)
    toast.show('地址已复制')
  } catch {
    toast.show('无法访问剪贴板，请手动复制项目地址', 'error')
  }
}

async function addResource() {
  if (!project.value || !newResource.value.title) return
  try {
    const resource = await api.addResource(project.value.id, newResource.value)
    project.value.resources = [resource, ...(project.value.resources ?? [])]
    project.value.resource_count = (project.value.resource_count ?? 0) + 1
    newResource.value = { title: '', type: 'DOC', url: '' }
    resourceOpen.value = false
    toast.show('资料已添加')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '资料添加失败', 'error')
  }
}

const formatDate = (date?: string | null) => date
  ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(date))
  : '—'

onMounted(load)
</script>

<template>
  <div class="page project-detail-page" :class="{ 'page-deleting': deleted }">
    <div v-if="loading" class="detail-skeleton">
      <div class="skeleton" style="width: 110px; height: 16px" />
      <div class="skeleton" style="width: 60%; height: 46px; margin-top: 22px" />
      <div class="skeleton" style="width: 100%; height: 210px; margin-top: 30px" />
    </div>
    <div v-else-if="!project" class="empty-surface">
      <div class="empty-state">
        <span class="empty-icon"><Folder :size="22" /></span>
        <strong>项目不存在或已被删除</strong>
        <p>它可能已被删除，或链接中的项目编号不正确。</p>
        <button class="secondary-btn small" @click="router.push('/projects')"><ArrowLeft :size="14" /> 返回项目列表</button>
      </div>
    </div>
    <template v-else>
      <button class="back-link" @click="router.push('/projects')"><ArrowLeft :size="15" /> 返回项目列表</button>
      <header class="detail-header">
        <div class="detail-identity">
          <ProjectMark :project="project" size="lg" />
          <div class="detail-title">
            <div class="detail-name-line">
              <h1>{{ project.name }}</h1>
              <StatusBadge :status="project.status" />
            </div>
            <div class="detail-meta">
              <span><Folder :size="14" /> {{ project.category_name ?? '未分类' }}</span>
              <span><Server :size="14" /> {{ project.source_type === 'LOCAL' ? '本地项目' : project.source_type === 'SERVER' ? '服务器部署' : '外部托管' }}</span>
              <span><Clock :size="14" /> 更新于 {{ formatDate(project.updated_at) }}</span>
            </div>
          </div>
        </div>
        <div class="detail-actions">
          <button class="icon-btn bordered" :class="{ selected: project.favorite }" title="收藏" @click="toggleFavorite">
            <Heart :size="17" :fill="project.favorite ? 'currentColor' : 'none'" />
          </button>
          <button class="secondary-btn" @click="router.push(`/projects/${project.id}/edit`)"><Pencil :size="15" /> 编辑</button>
          <button class="primary-btn" :disabled="!project.default_url" @click="openWorkspace">
            <ExternalLink :size="16" /> 打开项目
          </button>
          <div class="menu-wrap">
            <button class="icon-btn bordered" @click="menuOpen = !menuOpen"><MoreHorizontal :size="18" /></button>
            <Transition name="popover">
              <div v-if="menuOpen" class="popover-menu">
                <button @click="archive"><Archive :size="15" /> {{ project.archived ? '取消归档' : '归档项目' }}</button>
                <button class="danger" @click="menuOpen = false; deleteOpen = true"><Trash2 :size="15" /> 删除项目</button>
              </div>
            </Transition>
          </div>
        </div>
      </header>

      <div class="detail-layout">
        <main class="detail-main">
          <section class="surface detail-panel overview-panel">
            <div class="panel-heading"><div><h2>项目概览</h2><span>基本资料与工程组成</span></div></div>
            <p class="project-long-description">{{ project.description || '尚未填写项目说明。' }}</p>
            <div class="overview-grid">
              <div><span>项目标识</span><code>{{ project.project_code }}</code></div>
              <div><span>项目类型</span><strong>{{ project.project_type === 'WEB' ? 'Web 应用' : project.project_type === 'DESKTOP' ? '桌面应用' : project.project_type }}</strong></div>
              <div><span>部署环境</span><strong>{{ project.environment }}</strong></div>
              <div><span>创建时间</span><strong>{{ formatDate(project.created_at) }}</strong></div>
            </div>
            <div class="stack-block">
              <span>技术栈</span>
              <div v-if="project.tech_stack.length" class="stack-list"><span v-for="tech in project.tech_stack" :key="tech">{{ tech }}</span></div>
              <span v-else class="overview-empty-value">尚未登记</span>
            </div>
            <div class="stack-block">
              <span>标签</span>
              <div v-if="project.tag_details.length" class="tag-list">
                <RouterLink
                  v-for="tag in project.tag_details"
                  :key="tag.id"
                  :to="{ path: '/projects', query: { tags: String(tag.id) } }"
                  class="colored-tag"
                  :style="{ '--tag-color': tag.color }"
                >{{ tag.name }}</RouterLink>
              </div>
              <span v-else class="overview-empty-value">尚未关联标签</span>
            </div>
          </section>

          <section class="surface detail-panel">
            <div class="panel-heading">
              <div><h2>项目资料</h2><span>{{ project.resources?.length ?? 0 }} 个文件与链接</span></div>
              <button class="secondary-btn small" @click="resourceOpen = true"><Plus :size="14" /> 添加资料</button>
            </div>
            <div v-if="project.resources?.length" class="resource-list">
              <a
                v-for="resource in project.resources"
                :key="resource.id"
                :href="resource.url || undefined"
                :target="resource.url ? '_blank' : undefined"
                :rel="resource.url ? 'noopener noreferrer' : undefined"
                class="resource-row"
              >
                <span class="resource-type"><FileText :size="17" /></span>
                <span class="resource-copy"><strong>{{ resource.title }}</strong><span>{{ resource.type }} · 添加于 {{ formatDate(resource.created_at) }}</span></span>
                <ExternalLink v-if="resource.url" :size="15" class="muted-icon" />
              </a>
            </div>
            <div v-else class="inline-empty">还没有添加项目资料</div>
          </section>

          <section class="surface detail-panel">
            <div class="panel-heading"><div><h2>健康检查</h2><span>最近 24 次检测结果</span></div></div>
            <div v-if="project.checks?.length" class="check-history">
              <div v-for="check in project.checks" :key="check.id" class="check-row">
                <StatusBadge :status="check.status" compact />
                <span>{{ new Date(check.checked_at).toLocaleString('zh-CN') }}</span>
                <strong>{{ check.response_time }} ms</strong>
                <code>{{ check.http_status ?? '—' }}</code>
              </div>
            </div>
            <div v-else class="inline-empty">运行一次健康检查以开始记录状态历史</div>
          </section>
        </main>

        <aside class="detail-side">
          <section class="surface detail-panel access-panel">
            <div class="panel-heading"><div><h2>访问信息</h2><span>运行状态与入口</span></div></div>
            <div class="access-url">
              <Globe2 :size="16" />
              <code>{{ project.default_url || '尚未配置访问地址' }}</code>
              <button v-if="project.default_url" class="icon-btn" @click="copyUrl"><Copy :size="14" /></button>
            </div>
            <div class="status-summary">
              <StatusBadge :status="project.status" />
              <span>{{ statusText }}</span>
            </div>
            <button class="secondary-btn full" :disabled="checking || !project.default_url" @click="check">
              <LoaderCircle v-if="checking" :size="15" class="spin" /><RefreshCw v-else :size="15" />
              {{ checking ? '正在检测' : '立即检测' }}
            </button>
            <button class="primary-btn full" :disabled="!project.default_url" @click="openWorkspace">
              <ExternalLink :size="16" /> 在浏览器中打开
            </button>
          </section>

          <section class="surface detail-panel source-panel">
            <div class="panel-heading"><div><h2>来源信息</h2><span>工程与部署位置</span></div></div>
            <div v-if="project.git_url" class="source-row">
              <span><GitBranch :size="16" /></span>
              <div><small>代码仓库</small><a :href="project.git_url" target="_blank" rel="noopener noreferrer">{{ project.git_url }}</a></div>
            </div>
            <div v-if="project.local_path" class="source-row">
              <span><Code2 :size="16" /></span>
              <div><small>本地目录</small><code>{{ project.local_path }}</code></div>
            </div>
            <div class="source-row">
              <span><MapPin :size="16" /></span>
              <div><small>部署位置</small><strong>{{ project.source_type === 'LOCAL' ? '本机开发环境' : '远程服务器' }}</strong></div>
            </div>
          </section>
        </aside>
      </div>
    </template>

    <Transition name="modal">
      <div v-if="deleteOpen" class="modal-backdrop" @click.self="deleteOpen = false">
        <section class="modal">
          <button class="icon-btn modal-close" @click="deleteOpen = false"><X :size="18" /></button>
          <span class="modal-icon danger"><Trash2 :size="20" /></span>
          <h2>删除「{{ project?.name }}」？</h2>
          <p>项目及其资料、访问记录和健康检查历史都会被永久删除，此操作无法撤销。</p>
          <div class="modal-actions">
            <button class="secondary-btn" @click="deleteOpen = false">取消</button>
            <button class="danger-btn" @click="remove">确认删除</button>
          </div>
        </section>
      </div>
    </Transition>

    <Transition name="modal">
      <div v-if="resourceOpen" class="modal-backdrop" @click.self="resourceOpen = false">
        <section class="modal">
          <button class="icon-btn modal-close" @click="resourceOpen = false"><X :size="18" /></button>
          <span class="modal-icon"><FileText :size="20" /></span>
          <h2>添加项目资料</h2>
          <p>记录文档、设计稿或相关资源的访问入口。</p>
          <div class="modal-form">
            <label class="field"><span>资料名称</span><input v-model="newResource.title" placeholder="例如：部署说明" /></label>
            <label class="field"><span>资料类型</span><select v-model="newResource.type"><option value="DOC">文档</option><option value="DESIGN">设计资源</option><option value="LINK">外部链接</option></select></label>
            <label class="field"><span>访问地址（可选）</span><input v-model="newResource.url" type="url" placeholder="https://..." /></label>
          </div>
          <div class="modal-actions">
            <button class="secondary-btn" @click="resourceOpen = false">取消</button>
            <button class="primary-btn" @click="addResource"><Check :size="15" /> 添加资料</button>
          </div>
        </section>
      </div>
    </Transition>
  </div>
</template>
