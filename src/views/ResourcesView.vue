<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  BookOpen, ExternalLink, FileCode2, FileText, Link2,
  LoaderCircle, Pencil, Search, Trash2, X,
} from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { ProjectResource } from '../types'
import EmptyState from '../components/EmptyState.vue'

const router = useRouter()
const toast = useToastStore()
const resources = ref<ProjectResource[]>([])
const loading = ref(true)
const search = ref('')
const type = ref('ALL')
const editing = ref<ProjectResource | null>(null)
const deleting = ref<ProjectResource | null>(null)
const saving = ref(false)
const resourceForm = ref({ title: '', type: 'DOC', url: '' })
const filtered = computed(() => resources.value.filter((resource) =>
  (type.value === 'ALL' || resource.type === type.value)
  && (!search.value || `${resource.title} ${resource.project_name}`.toLowerCase().includes(search.value.toLowerCase()))))

async function load() {
  try {
    resources.value = await api.resources()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '资料加载失败', 'error')
  } finally {
    loading.value = false
  }
}

function openEditor(resource: ProjectResource) {
  editing.value = resource
  resourceForm.value = { title: resource.title, type: resource.type, url: resource.url }
}

async function save() {
  if (!resourceForm.value.title.trim() || !editing.value) return
  saving.value = true
  try {
    const updated = await api.updateResource(editing.value.id, resourceForm.value)
    const index = resources.value.findIndex((item) => item.id === updated.id)
    if (index !== -1) resources.value[index] = { ...resources.value[index], ...updated }
    editing.value = null
    toast.show('资料已更新')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '资料更新失败', 'error')
  } finally {
    saving.value = false
  }
}

async function remove(resource: ProjectResource) {
  try {
    await api.deleteResource(resource.id)
    resources.value = resources.value.filter((item) => item.id !== resource.id)
    deleting.value = null
    toast.show('资料已删除')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '资料删除失败', 'error')
  }
}

const iconFor = (resourceType: string) => resourceType === 'LINK' ? Link2 : resourceType === 'DESIGN' ? FileCode2 : FileText
const date = (value: string) => new Date(value).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })

onMounted(load)
</script>

<template>
  <div class="page resources-page">
    <header class="page-heading">
      <div><span class="page-eyebrow">PROJECT MATERIALS</span><h1>资源中心</h1><p>项目文档、链接和设计资料统一归档。</p></div>
    </header>
    <div class="resource-toolbar">
      <label class="search-control"><Search :size="16" /><input v-model="search" placeholder="搜索资料或项目..." /></label>
      <div class="segmented">
        <button v-for="item in [{ value: 'ALL', label: '全部' }, { value: 'DOC', label: '文档' }, { value: 'LINK', label: '链接' }, { value: 'DESIGN', label: '设计' }]" :key="item.value" :class="{ active: type === item.value }" @click="type = item.value">{{ item.label }}</button>
      </div>
      <span class="resource-count">{{ filtered.length }} 条资料</span>
    </div>
    <div v-if="loading" class="skeleton resource-loading" />
    <div v-else-if="!filtered.length" class="empty-surface">
      <EmptyState title="没有找到资料" description="可以从项目详情页添加文档和链接。"><button class="primary-btn" @click="router.push('/projects')"><BookOpen :size="16" /> 浏览项目</button></EmptyState>
    </div>
    <div v-else class="resource-groups">
      <article v-for="resource in filtered" :key="resource.id" class="resource-card">
        <span class="resource-card-icon"><component :is="iconFor(resource.type)" :size="19" /></span>
        <div class="resource-card-main">
          <div class="resource-card-title"><h3>{{ resource.title }}</h3><span>{{ resource.type }}</span></div>
          <button @click="router.push(`/projects/${resource.project_id}`)">{{ resource.project_name }}</button>
        </div>
        <span class="resource-date">{{ date(resource.created_at) }}</span>
        <div class="resource-card-actions">
          <a v-if="resource.url" :href="resource.url" target="_blank" rel="noopener noreferrer" class="icon-btn" title="打开资料"><ExternalLink :size="15" /></a>
          <button class="icon-btn" title="编辑资料" @click="openEditor(resource)"><Pencil :size="14" /></button>
          <button class="icon-btn" title="删除资料" @click="deleting = resource"><Trash2 :size="14" /></button>
        </div>
      </article>
    </div>

    <Transition name="modal">
      <div v-if="editing" class="modal-backdrop" @click.self="editing = null">
        <form class="modal" @submit.prevent="save">
          <button type="button" class="icon-btn modal-close" @click="editing = null"><X :size="18" /></button>
          <span class="modal-icon"><Pencil :size="18" /></span>
          <h2>编辑项目资料</h2>
          <p>更新资料名称、类型或访问入口。</p>
          <div class="modal-form">
            <label class="field"><span>资料名称</span><input v-model="resourceForm.title" required maxlength="120" autofocus /></label>
            <label class="field"><span>资料类型</span><select v-model="resourceForm.type"><option value="DOC">文档</option><option value="DESIGN">设计资源</option><option value="LINK">外部链接</option></select></label>
            <label class="field"><span>访问地址（可选）</span><input v-model="resourceForm.url" type="url" placeholder="https://..." /></label>
          </div>
          <div class="modal-actions"><button type="button" class="secondary-btn" @click="editing = null">取消</button><button class="primary-btn" :disabled="saving"><LoaderCircle v-if="saving" :size="15" class="spin" />{{ saving ? '保存中' : '保存资料' }}</button></div>
        </form>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="deleting" class="modal-backdrop" @click.self="deleting = null">
        <section class="modal">
          <span class="modal-icon danger"><Trash2 :size="18" /></span>
          <h2>删除「{{ deleting.title }}」？</h2>
          <p>这份资料会从项目中永久移除，此操作无法撤销。</p>
          <div class="modal-actions"><button class="secondary-btn" @click="deleting = null">取消</button><button class="danger-btn" @click="remove(deleting)">确认删除</button></div>
        </section>
      </div>
    </Transition>
  </div>
</template>
