<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowUpRight, Database, Folder, FolderKanban, Layers3, Pencil, Plus, Sparkles, Terminal, Trash2, X,
} from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { Category } from '../types'

const router = useRouter()
const toast = useToastStore()
const categories = ref<Category[]>([])
const loading = ref(true)
const editing = ref<Category | null>(null)
const modalOpen = ref(false)
const deleting = ref<Category | null>(null)
const form = reactive({ name: '', color: '#3e63dd', icon: 'layers' })
const colors = ['#3e63dd', '#7c5ce5', '#0f8b75', '#cf6c25', '#d1435b', '#346fa6', '#6e7681', '#a26bd1']
const categoryIcons = { layers: Layers3, sparkles: Sparkles, terminal: Terminal, database: Database, folder: Folder }
const totalProjects = computed(() => categories.value.reduce((total, category) => total + (category.project_count ?? 0), 0))

function iconFor(icon: string) {
  return categoryIcons[icon as keyof typeof categoryIcons] ?? Folder
}

async function load() {
  try {
    categories.value = await api.categories()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '分类加载失败', 'error')
  } finally {
    loading.value = false
  }
}

function openEditor(category?: Category) {
  editing.value = category ?? null
  Object.assign(form, category
    ? { name: category.name, color: category.color, icon: category.icon }
    : { name: '', color: '#3e63dd', icon: 'layers' })
  modalOpen.value = true
}

async function save() {
  if (!form.name.trim()) return
  try {
    if (editing.value) await api.updateCategory(editing.value.id, form)
    else await api.createCategory(form)
    toast.show(editing.value ? '分类已更新' : '分类已创建')
    modalOpen.value = false
    await load()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '保存失败', 'error')
  }
}

async function remove() {
  if (!deleting.value) return
  try {
    await api.deleteCategory(deleting.value.id)
    toast.show('分类已删除，相关项目已移至未分类')
    deleting.value = null
    await load()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '分类删除失败', 'error')
  }
}

onMounted(load)
</script>

<template>
  <div class="page categories-page">
    <header class="page-heading">
      <div><span class="page-eyebrow">ORGANIZATION</span><h1>项目分类</h1><p>用清晰的结构组织你的项目集合。</p></div>
      <button class="primary-btn" @click="openEditor()"><Plus :size="17" /> 新建分类</button>
    </header>
    <div class="management-summary">
      <div>
        <span><b>{{ categories.length }}</b> 个分类</span>
        <i />
        <span><b>{{ totalProjects }}</b> 个项目已归类</span>
      </div>
      <small>通过分类可在项目中心快速缩小范围</small>
    </div>
    <div v-if="loading" class="category-grid">
      <div v-for="i in 4" :key="i" class="skeleton category-card" />
    </div>
    <div v-else class="category-grid">
      <article v-for="category in categories" :key="category.id" class="category-card">
        <div class="category-card-top">
          <span class="category-icon" :style="{ color: category.color, background: `${category.color}12` }" :title="category.icon">
            <component :is="iconFor(category.icon)" :size="19" />
          </span>
          <div class="category-menu-actions">
            <button class="icon-btn bordered" :aria-label="`编辑分类：${category.name}`" title="编辑分类" @click="openEditor(category)"><Pencil :size="15" /></button>
            <button class="icon-btn bordered" :aria-label="`删除分类：${category.name}`" title="删除分类" @click="deleting = category"><Trash2 :size="15" /></button>
          </div>
        </div>
        <h3>{{ category.name }}</h3>
        <span>{{ category.project_count ?? 0 }} 个项目</span>
        <div class="category-card-footer">
          <span class="category-tone" :title="`标识颜色 ${category.color.toUpperCase()}`"><i :style="{ background: category.color }" />{{ category.color.toUpperCase() }}</span>
          <button class="category-project-link" :aria-label="`查看${category.name}分类下的项目`" @click="router.push(`/projects?category=${category.id}`)">查看 <ArrowUpRight :size="13" /></button>
        </div>
      </article>
      <button class="category-add-card" @click="openEditor()"><Plus :size="21" /><span>添加分类</span></button>
    </div>

    <Transition name="modal">
      <div v-if="modalOpen" class="modal-backdrop" @click.self="modalOpen = false">
        <section class="modal">
          <button class="icon-btn modal-close" @click="modalOpen = false"><X :size="18" /></button>
          <span class="modal-icon"><FolderKanban :size="20" /></span>
          <h2>{{ editing ? '编辑分类' : '新建分类' }}</h2>
          <p>分类会同步到项目列表和筛选器中。</p>
          <div class="modal-form">
            <label class="field"><span>分类名称</span><input v-model="form.name" autofocus placeholder="例如：客户端应用" @keyup.enter="save" /></label>
            <div class="field field-with-chevron">
              <span>标识颜色</span>
              <div class="color-picker">
                <button v-for="color in colors" :key="color" :class="{ selected: form.color === color }" :style="{ background: color }" @click="form.color = color"><CheckIcon v-if="form.color === color" /></button>
              </div>
            </div>
          </div>
          <div class="modal-actions"><button class="secondary-btn" @click="modalOpen = false">取消</button><button class="primary-btn" @click="save">保存分类</button></div>
        </section>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="deleting" class="modal-backdrop" @click.self="deleting = null">
        <section class="modal"><span class="modal-icon danger"><Trash2 :size="20" /></span><h2>删除「{{ deleting.name }}」？</h2><p>分类下的项目会保留并变为未分类。</p><div class="modal-actions"><button class="secondary-btn" @click="deleting = null">取消</button><button class="danger-btn" @click="remove">删除分类</button></div></section>
      </div>
    </Transition>
  </div>
</template>

<script lang="ts">
import { Check } from 'lucide-vue-next'
const CheckIcon = Check
</script>

