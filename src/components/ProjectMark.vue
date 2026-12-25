<script setup lang="ts">
import { computed } from 'vue'
import type { Project } from '../types'

const props = defineProps<{ project: Project; size?: 'sm' | 'md' | 'lg' | 'tab' }>()
const initials = computed(() => props.project.name
  .split(/[\s-_]+/)
  .map((part) => part.charAt(0))
  .join('')
  .slice(0, 2)
  .toUpperCase())
</script>

<template>
  <span
    class="project-mark"
    :class="[`mark-${size ?? 'md'}`, `project-mark-${project.id % 6}`]"
    :title="project.name"
  >{{ initials }}</span>
</template>
