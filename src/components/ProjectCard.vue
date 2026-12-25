<script setup lang="ts">
import { ExternalLink, Heart, Play } from 'lucide-vue-next'
import type { Project } from '../types'
import ProjectMark from './ProjectMark.vue'
import StatusBadge from './StatusBadge.vue'

defineProps<{ project: Project; variant?: 'default' | 'compact' }>()
defineEmits<{ favorite: [project: Project]; open: [project: Project] }>()
</script>

<template>
  <article
    class="project-card"
    :class="{ 'project-card-compact': variant === 'compact' }"
    role="button"
    tabindex="0"
    @click="$router.push(`/projects/${project.id}`)"
    @keydown.enter="$router.push(`/projects/${project.id}`)"
  >
    <div class="card-heading">
      <ProjectMark :project="project" />
      <div class="card-title">
        <h3>{{ project.name }}</h3>
        <span>{{ project.project_code }}</span>
      </div>
      <button
        class="icon-btn favorite-button"
        :class="{ selected: project.favorite }"
        :aria-label="project.favorite ? '取消收藏' : '收藏项目'"
        @click.stop="$emit('favorite', project)"
      >
        <Heart :size="16" :fill="project.favorite ? 'currentColor' : 'none'" />
      </button>
    </div>
    <p class="card-description">{{ project.description || '尚未填写项目说明。' }}</p>
    <div class="card-tags">
      <span v-if="project.category_name" class="category-label">
        <i :style="{ background: project.category_color ?? '#64748b' }" />{{ project.category_name }}
      </span>
      <span v-for="tech in project.tech_stack.slice(0, 2)" :key="tech" class="tag">{{ tech }}</span>
      <span v-if="project.tech_stack.length > 2" class="tag">+{{ project.tech_stack.length - 2 }}</span>
      <span
        v-for="tag in project.tag_details.slice(0, 2)"
        :key="`tag-${tag.id}`"
        class="colored-tag card-colored-tag"
        :style="{ '--tag-color': tag.color }"
      >{{ tag.name }}</span>
      <span v-if="project.tag_details.length > 2" class="tag">+{{ project.tag_details.length - 2 }}</span>
    </div>
    <div class="card-footer">
      <StatusBadge :status="project.status" />
      <div class="card-actions">
        <span class="source-label">{{ project.source_type === 'LOCAL' ? '本地' : project.source_type === 'SERVER' ? '服务器' : '外部' }}</span>
        <button
          class="card-open"
          :disabled="!project.default_url"
          :title="project.default_url ? '打开项目' : '尚未配置访问地址'"
          @click.stop="$emit('open', project)"
        >
          <Play :size="14" fill="currentColor" />
        </button>
        <ExternalLink :size="14" class="card-link-icon" aria-hidden="true" />
      </div>
    </div>
  </article>
</template>
