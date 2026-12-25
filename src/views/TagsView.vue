<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Check, FolderKanban, Pencil, Plus, Search, Tag as TagIcon, Trash2, X,
} from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { Tag } from '../types'

const router = useRouter()
const toast = useToastStore()
const tags = ref<Tag[]>([])
const loading = ref(true)
const query = ref('')
const editorOpen = ref(false)
const editing = ref<Tag | null>(null)
const deleting = ref<Tag | null>(null)
const saving = ref(false)
const form = reactive({ name: '', color: '#346fa6', description: '' })
const colors = ['#346fa6', '#0f8b75', '#cf6c25', '#7656c9', '#b45b72', '#527a35', '#d1435b', '#6e7681']
const usedCount = computed(() => tags.value.filter((tag) => tag.project_count > 0).length)
let searchTimer: ReturnType<typeof setTimeout>

async function load() {
  loading.value = true
  try {
    tags.value = await api.tags(query.value)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '标签加载失败', 'error')
  } finally {
    loading.value = false
  }
}

function openEditor(tag?: Tag) {
  editing.value = tag ?? null
  Object.assign(form, tag
    ? { name: tag.name, color: tag.color, description: tag.description }
    : { name: '', color: colors[tags.value.length % colors.length], description: '' })
  editorOpen.value = true
}

async function save() {
  if (!form.name.trim() || saving.value) return
  saving.value = true
  try {
    if (editing.value) {
      await api.updateTag(editing.value.id, form)
      toast.show('标签已更新')
    } else {
      await api.createTag(form)
      toast.show('标签已创建')
    }
    editorOpen.value = false
    await load()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '标签保存失败', 'error')
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (!deleting.value) return
  try {
    await api.deleteTag(deleting.value.id)
    toast.show('标签已删除')
    deleting.value = null
    await load()
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '标签删除失败', 'error')
  }
}

watch(query, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(load, 220)
})
onMounted(load)
onBeforeUnmount(() => clearTimeout(searchTimer))
</script>

<template>
  <div class="page tags-page">
    <header class="page-heading">
      <div>
        <span class="page-eyebrow">ORGANIZATION</span>
        <h1>标签管理</h1>
        <p>统一维护项目标签，并通过组合筛选定位项目。</p>
      </div>
      <button class="primary-btn" @click="openEditor()"><Plus :size="17" /> 新建标签</button>
    </header>

    <section class="tag-summary management-summary">
      <div>
        <span><b>{{ tags.length }}</b> {{ query ? '个匹配标签' : '个标签' }}</span>
        <i />
        <span><b>{{ usedCount }}</b> 个正在使用</span>
      </div>
      <label class="tag-search">
        <Search :size="15" />
        <input v-model="query" aria-label="搜索标签" placeholder="搜索标签名称或描述" maxlength="80" />
        <button v-if="query" aria-label="清除标签搜索" @click="query = ''"><X :size="13" /></button>
      </label>
    </section>

    <div v-if="loading" class="tag-management-list surface">
      <div v-for="i in 6" :key="i" class="skeleton tag-row-skeleton" />
    </div>
    <div v-else-if="tags.length" class="tag-management-list surface">
      <div class="tag-table-head">
        <span>标签</span><span>描述</span><span>关联项目</span><span>更新时间</span><span />
      </div>
      <article v-for="tag in tags" :key="tag.id" class="tag-management-row">
        <div class="tag-identity">
          <span class="tag-color-swatch" :style="{ background: tag.color }" />
          <div><strong>{{ tag.name }}</strong><code>{{ tag.normalized_name }}</code></div>
        </div>
        <span class="tag-description">{{ tag.description || '暂无描述' }}</span>
        <button class="tag-usage" :class="{ empty: !tag.project_count }" @click="tag.project_count && router.push({ path: '/projects', query: { tags: String(tag.id) } })">
          <b>{{ tag.project_count }}</b> 个项目
        </button>
        <time>{{ new Date(tag.updated_at).toLocaleDateString('zh-CN') }}</time>
        <div class="tag-row-actions">
          <button class="icon-btn" title="编辑标签" @click="openEditor(tag)"><Pencil :size="14" /></button>
          <button class="icon-btn" title="删除标签" @click="deleting = tag"><Trash2 :size="14" /></button>
        </div>
      </article>
    </div>
    <div v-else class="empty-surface">
      <div class="empty-state">
        <span class="empty-icon"><TagIcon :size="22" /></span>
        <strong>{{ query ? '没有匹配的标签' : '还没有标签' }}</strong>
        <p>{{ query ? '尝试使用其他名称或描述搜索。' : '创建标签后即可在项目中关联。' }}</p>
        <button v-if="!query" class="primary-btn" @click="openEditor()"><Plus :size="15" /> 新建标签</button>
      </div>
    </div>

    <Transition name="modal">
      <div v-if="editorOpen" class="modal-backdrop" @click.self="editorOpen = false">
        <section class="modal">
          <button class="icon-btn modal-close" aria-label="关闭" @click="editorOpen = false"><X :size="18" /></button>
          <span class="modal-icon"><TagIcon :size="20" /></span>
          <h2>{{ editing ? '编辑标签' : '新建标签' }}</h2>
          <p>标签名称不区分大小写去重，颜色会同步用于项目列表和详情。</p>
          <div class="modal-form">
            <label class="field">
              <span>标签名称</span>
              <input v-model="form.name" data-testid="tag-name" maxlength="40" autofocus placeholder="例如：TypeScript" @keyup.enter="save" />
            </label>
            <div class="field">
              <span>标签颜色</span>
              <div class="color-picker">
                <button v-for="color in colors" :key="color" type="button" :aria-label="color" :class="{ selected: form.color === color }" :style="{ background: color }" @click="form.color = color">
                  <Check v-if="form.color === color" :size="13" />
                </button>
              </div>
            </div>
            <label class="field">
              <span>描述 <small>可选，最多 200 字</small></span>
              <textarea v-model="form.description" data-testid="tag-description" rows="3" maxlength="200" placeholder="说明标签适用的项目范围" />
            </label>
          </div>
          <div class="modal-actions">
            <button class="secondary-btn" @click="editorOpen = false">取消</button>
            <button class="primary-btn" :disabled="saving || !form.name.trim()" @click="save">{{ saving ? '正在保存' : '保存标签' }}</button>
          </div>
        </section>
      </div>
    </Transition>

    <Transition name="modal">
      <div v-if="deleting" class="modal-backdrop" @click.self="deleting = null">
        <section class="modal">
          <span class="modal-icon danger"><Trash2 :size="20" /></span>
          <h2>删除「{{ deleting.name }}」？</h2>
          <p v-if="deleting.project_count">该标签仍被 {{ deleting.project_count }} 个项目使用。请先在项目中解除关联，再删除标签。</p>
          <p v-else>删除后无法恢复。已有项目数据不会受到影响。</p>
          <div class="modal-actions">
            <button class="secondary-btn" @click="deleting = null">取消</button>
            <button v-if="!deleting.project_count" class="danger-btn" @click="remove">删除标签</button>
            <button v-else class="primary-btn" @click="router.push({ path: '/projects', query: { tags: String(deleting.id) } })">
              <FolderKanban :size="14" /> 查看关联项目
            </button>
          </div>
        </section>
      </div>
    </Transition>
  </div>
</template>
