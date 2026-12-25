<script setup lang="ts">
import { ArrowLeft, Compass, FolderKanban } from 'lucide-vue-next'
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<template>
  <main class="not-found-page">
    <section class="not-found-panel">
      <span class="not-found-code">404</span>
      <span class="not-found-icon"><Compass :size="25" /></span>
      <h1>页面不存在</h1>
      <p>当前地址没有对应页面，可能已被移动或输入有误。</p>
      <div class="not-found-actions">
        <button class="secondary-btn" @click="router.back()"><ArrowLeft :size="15" /> 返回上一页</button>
        <button class="primary-btn" @click="router.push('/dashboard')"><FolderKanban :size="15" /> 回到工作台</button>
      </div>
    </section>
  </main>
</template>
