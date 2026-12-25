<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Check, ChevronDown, LoaderCircle, Plus, Tag as TagIcon, X } from 'lucide-vue-next'
import { api } from '../api'
import { useToastStore } from '../stores/toast'
import type { Category, Project, ProjectStatus, SourceType, Tag } from '../types'

const route = useRoute()
const router = useRouter()
const toast = useToastStore()
const isEdit = computed(() => Boolean(route.params.id))
const categories = ref<Category[]>([])
const availableTags = ref<Tag[]>([])
const selectedTagIds = ref<number[]>([])
const tagSaving = ref(false)
const saving = ref(false)
const loading = ref(isEdit.value)
const techDraft = ref('')
const tagDraft = ref('')

const form = reactive({
  name: '',
  project_code: '',
  description: '',
  category_id: '',
  project_type: 'WEB',
  source_type: 'LOCAL' as SourceType,
  tech_stack: [] as string[],
  tags: [] as string[],
  git_url: '',
  default_url: '',
  local_path: '',
  start_command: '',
  environment: 'DEV',
  status: 'UNKNOWN' as ProjectStatus,
  featured: true,
  embed_mode: 'AUTO' as 'AUTO' | 'NEW_WINDOW',
})

function normalizeCode() {
  if (isEdit.value) return
  form.project_code = form.name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

function addTech() {
  const value = techDraft.value.trim()
  if (value && !form.tech_stack.includes(value)) form.tech_stack.push(value)
  techDraft.value = ''
}

function toggleTag(id: number) {
  selectedTagIds.value = selectedTagIds.value.includes(id)
    ? selectedTagIds.value.filter((tagId) => tagId !== id)
    : [...selectedTagIds.value, id]
}

const selectedTags = computed(() => availableTags.value.filter((tag) => selectedTagIds.value.includes(tag.id)))

async function createAndSelectTag() {
  const value = tagDraft.value.trim()
  if (!value || tagSaving.value) return
  tagSaving.value = true
  try {
    const tag = await api.createTag({ name: value, color: '#346fa6' })
    availableTags.value = [...availableTags.value, tag].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    if (!selectedTagIds.value.includes(tag.id)) selectedTagIds.value.push(tag.id)
    tagDraft.value = ''
    toast.show(`标签「${tag.name}」已创建并选中`)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '标签创建失败', 'error')
  } finally {
    tagSaving.value = false
  }
}

async function submit() {
  saving.value = true
  try {
    const payload = {
      ...form,
      category_id: form.category_id ? Number(form.category_id) : null,
      tag_ids: selectedTagIds.value,
    }
    const project = isEdit.value
      ? await api.updateProject(String(route.params.id), payload)
      : await api.createProject(payload)
    toast.show(isEdit.value ? '项目信息已更新' : '项目创建成功')
    await router.push(`/projects/${project.id}`)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '保存项目失败', 'error')
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  try {
    ;[categories.value, availableTags.value] = await Promise.all([api.categories(), api.tags()])
    if (!isEdit.value) return
    const project = await api.project(String(route.params.id))
    Object.assign(form, {
      ...project,
      category_id: project.category_id ? String(project.category_id) : '',
    })
    selectedTagIds.value = project.tag_details.map((tag) => tag.id)
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '项目表单加载失败', 'error')
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="page form-page">
    <button class="back-link" @click="router.back()"><ArrowLeft :size="15" /> 返回</button>
    <header class="page-heading form-heading">
      <div>
        <span class="page-eyebrow">{{ isEdit ? 'EDIT PROJECT' : 'NEW PROJECT' }}</span>
        <h1>{{ isEdit ? '编辑项目' : '新建项目' }}</h1>
        <p>{{ isEdit ? '更新项目资料、部署信息和访问设置。' : '将一个新项目添加到你的工作空间。' }}</p>
      </div>
      <span class="form-mode">{{ isEdit ? '编辑现有项目' : '建立新项目' }}</span>
    </header>

    <div v-if="loading" class="skeleton form-loading" />
    <form v-else class="project-form" @submit.prevent="submit">
      <section class="surface form-section">
        <div class="form-section-heading">
          <span>01</span>
          <div><h2>基本信息</h2><p>用于在项目中心和搜索结果中识别项目。</p></div>
        </div>
        <div class="form-grid">
          <label class="field span-2">
            <span>项目名称 <i>*</i></span>
            <input v-model="form.name" required placeholder="例如：云端笔记" @blur="normalizeCode" />
          </label>
          <label class="field field-with-chevron">
            <span>项目标识 <i>*</i></span>
            <input v-model="form.project_code" required placeholder="CLOUD-NOTE" pattern="[A-Za-z0-9\-]+" />
            <small>唯一编码，支持字母、数字和连字符</small>
          </label>
          <label class="field">
            <span>项目分类</span>
            <select v-model="form.category_id">
              <option value="">选择分类</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
            <ChevronDown :size="14" class="field-chevron" />
          </label>
          <label class="field span-2">
            <span>项目简介 <i>*</i></span>
            <textarea v-model="form.description" required rows="4" placeholder="用一两句话说明项目的用途与亮点。" />
          </label>
        </div>
      </section>

      <section class="surface form-section">
        <div class="form-section-heading">
          <span>02</span>
          <div><h2>技术信息</h2><p>记录项目的类型与技术组成，便于快速筛选。</p></div>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>项目类型</span>
            <select v-model="form.project_type"><option value="WEB">Web 应用</option><option value="DESKTOP">桌面应用</option><option value="MOBILE">移动应用</option><option value="SERVICE">后端服务</option></select>
          </label>
          <label class="field">
            <span>部署环境</span>
            <select v-model="form.environment"><option value="DEV">开发环境</option><option value="STAGING">测试环境</option><option value="PROD">生产环境</option></select>
          </label>
          <div class="field span-2">
            <span>技术栈</span>
            <div class="token-input">
              <span v-for="tech in form.tech_stack" :key="tech" class="token">{{ tech }}<button type="button" @click="form.tech_stack = form.tech_stack.filter(v => v !== tech)"><X :size="11" /></button></span>
              <input v-model="techDraft" placeholder="输入后按 Enter 添加" @keydown.enter.prevent="addTech" />
            </div>
          </div>
          <div class="field span-2">
            <span>项目标签</span>
            <div class="tag-selector">
              <button
                v-for="tag in availableTags"
                :key="tag.id"
                type="button"
                class="tag-option"
                :class="{ selected: selectedTagIds.includes(tag.id) }"
                :style="{ '--tag-color': tag.color }"
                :aria-pressed="selectedTagIds.includes(tag.id)"
                @click="toggleTag(tag.id)"
              >
                <i />{{ tag.name }}<Check v-if="selectedTagIds.includes(tag.id)" :size="12" />
              </button>
              <span v-if="!availableTags.length" class="tag-selector-empty">还没有可用标签</span>
            </div>
            <div class="tag-create-row">
              <TagIcon :size="15" />
              <input
                v-model="tagDraft"
                aria-label="新建标签"
                placeholder="新建标签，例如：TypeScript"
                maxlength="40"
                @keydown.enter.prevent="createAndSelectTag"
              />
              <button type="button" class="secondary-btn small" :disabled="tagSaving || !tagDraft.trim()" @click="createAndSelectTag">
                <Plus :size="14" /> 新建并选择
              </button>
            </div>
            <div v-if="selectedTags.length" class="selected-tag-list">
              <span v-for="tag in selectedTags" :key="tag.id" class="colored-tag" :style="{ '--tag-color': tag.color }">
                {{ tag.name }}
                <button type="button" :aria-label="`取消标签 ${tag.name}`" @click="toggleTag(tag.id)"><X :size="11" /></button>
              </span>
            </div>
          </div>
        </div>
      </section>

      <section class="surface form-section">
        <div class="form-section-heading">
          <span>03</span>
          <div><h2>访问与部署</h2><p>配置项目入口；地址仅允许 HTTP 或 HTTPS。</p></div>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>项目来源</span>
            <select v-model="form.source_type"><option value="LOCAL">本地项目</option><option value="SERVER">服务器项目</option><option value="EXTERNAL">外部托管</option></select>
          </label>
          <label class="field">
            <span>运行状态</span>
            <select v-model="form.status"><option value="UNKNOWN">未检测</option><option value="RUNNING">运行中</option><option value="STOPPED">已停止</option><option value="MAINTENANCE">维护中</option></select>
          </label>
          <label class="field span-2">
            <span>项目访问地址</span>
            <input v-model="form.default_url" type="url" placeholder="http://localhost:3000 或 https://project.example.com" />
          </label>
          <label class="field span-2">
            <span>Git 仓库地址</span>
            <input v-model="form.git_url" type="url" placeholder="https://github.com/your-name/project" />
          </label>
          <label v-if="form.source_type === 'LOCAL'" class="field span-2">
            <span>本地项目目录</span>
            <input v-model="form.local_path" placeholder="D:\workspace\my-project" />
          </label>
          <label v-if="form.source_type === 'LOCAL'" class="field span-2">
            <span>启动命令（仅作为登记信息）</span>
            <input v-model="form.start_command" placeholder="npm run dev" />
          </label>
          <label class="field">
            <span>内嵌方式</span>
            <select v-model="form.embed_mode"><option value="AUTO">自动尝试内嵌</option><option value="NEW_WINDOW">始终新窗口打开</option></select>
          </label>
          <label class="check-field">
            <input v-model="form.featured" type="checkbox" />
            <span><strong>在工作台展示</strong><small>在首页重点项目区域显示</small></span>
          </label>
        </div>
      </section>

      <footer class="form-footer">
        <button type="button" class="secondary-btn" @click="router.back()">取消</button>
        <button class="primary-btn" :disabled="saving">
          <LoaderCircle v-if="saving" :size="16" class="spin" /><Check v-else :size="16" />
          {{ saving ? '正在保存' : isEdit ? '保存修改' : '创建项目' }}
        </button>
      </footer>
    </form>
  </div>
</template>
