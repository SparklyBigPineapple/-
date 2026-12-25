<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { AlertTriangle, CircleCheck, CircleX, Info, X } from 'lucide-vue-next'
import { useToastStore } from './stores/toast'
import { useReleaseStore } from './stores/release'

const toast = useToastStore()
const router = useRouter()
const release = useReleaseStore()
const releaseMismatch = computed(() => {
  if (!release.started) return false
  const { current, expectedBuildId } = release
  return !current
    || (Boolean(expectedBuildId) && current.buildId !== expectedBuildId)
    || current.version !== __APP_VERSION__
})

function handleUnauthorized() {
  router.push({ name: 'login' })
}

onMounted(() => window.addEventListener('hub:unauthorized', handleUnauthorized))
onBeforeUnmount(() => window.removeEventListener('hub:unauthorized', handleUnauthorized))
</script>

<template>
  <RouterView />
  <div v-if="releaseMismatch" class="release-warning" role="alert">
    <AlertTriangle :size="16" />
    <span>当前页面与后端版本不一致，请刷新页面或联系管理员确认发布状态。</span>
    <button title="关闭提示" aria-label="关闭版本提示" @click="release.started = false"><X :size="15" /></button>
  </div>
  <div class="toast-stack" aria-live="polite">
    <TransitionGroup name="toast">
      <button
        v-for="item in toast.items"
        :key="item.id"
        class="toast"
        :class="`toast-${item.type}`"
        @click="toast.remove(item.id)"
      >
        <CircleCheck v-if="item.type === 'success'" :size="18" />
        <CircleX v-else-if="item.type === 'error'" :size="18" />
        <Info v-else :size="18" />
        <span>{{ item.message }}</span>
        <X v-if="item.persistent" :size="15" class="toast-close" />
      </button>
    </TransitionGroup>
  </div>
</template>
