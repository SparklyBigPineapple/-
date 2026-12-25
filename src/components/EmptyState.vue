<script setup lang="ts">
import { FolderOpen } from 'lucide-vue-next'

defineProps<{ title: string; description: string }>()
</script>

<template>
  <div class="empty-state">
    <div class="empty-icon"><FolderOpen :size="20" /></div>
    <strong>{{ title }}</strong>
    <p>{{ description }}</p>
    <slot />
  </div>
</template>
