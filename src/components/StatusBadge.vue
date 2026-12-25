<script setup lang="ts">
import { computed } from 'vue'
import type { ProjectStatus } from '../types'

const props = defineProps<{ status: ProjectStatus; compact?: boolean }>()
const labels: Record<ProjectStatus, string> = {
  RUNNING: '运行中',
  STOPPED: '已停止',
  UNREACHABLE: '无法访问',
  UNKNOWN: '未检测',
  MAINTENANCE: '维护中',
  ARCHIVED: '已归档',
}
const label = computed(() => labels[props.status] ?? '未检测')
</script>

<template>
  <span class="status-badge" :class="[`status-${status.toLowerCase()}`, { compact }]">
    <i class="status-dot" />
    {{ label }}
  </span>
</template>
