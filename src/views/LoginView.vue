<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-vue-next'
import { useSessionStore } from '../stores/session'

const session = useSessionStore()
const router = useRouter()
const route = useRoute()
const email = ref('')
const password = ref('')
const showPassword = ref(false)
const loading = ref(false)
const error = ref('')

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await session.login(email.value, password.value)
    const redirect = String(route.query.redirect ?? '')
    await router.push(redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/dashboard')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '登录失败'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-page">
    <section class="login-intro">
      <div class="login-brand">
        <span class="brand-symbol"><span /><span /></span>
        <strong>PROJECT HUB</strong>
      </div>
      <div class="login-message">
        <span class="overline">PERSONAL PROJECT WORKSPACE</span>
        <h1>项目、状态与资料，<br />保持在同一处。</h1>
        <p>为个人项目建立一个清晰、可维护的工作空间。从项目记录到日常访问，减少来回切换。</p>
      </div>
      <div class="login-index" aria-hidden="true">
        <div><span>01</span><strong>项目档案</strong><small>统一的项目信息与访问入口</small></div>
        <div><span>02</span><strong>运行视图</strong><small>状态与可用性集中呈现</small></div>
        <div><span>03</span><strong>组织方式</strong><small>分类、标签与收藏协同筛选</small></div>
      </div>
      <p class="login-footnote">Personal Project Hub · 本地工作空间</p>
    </section>

    <section class="login-form-side">
      <form class="login-form" @submit.prevent="submit">
        <div class="login-form-heading">
          <span class="signin-mark"><span class="brand-symbol"><span /><span /></span></span>
          <h2>欢迎回来</h2>
          <p>登录你的个人项目工作空间</p>
        </div>
        <label class="field">
          <span>邮箱地址</span>
          <input v-model="email" type="email" autocomplete="username" required placeholder="name@example.com" />
        </label>
        <label class="field">
          <span>密码</span>
          <span class="password-field">
            <input
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="current-password"
              required
              placeholder="输入登录密码"
            />
            <button type="button" class="icon-btn" @click="showPassword = !showPassword">
              <EyeOff v-if="showPassword" :size="17" />
              <Eye v-else :size="17" />
            </button>
          </span>
        </label>
        <div v-if="error" class="form-error">{{ error }}</div>
        <button class="primary-btn login-submit" :disabled="loading">
          <LoaderCircle v-if="loading" class="spin" :size="17" />
          <span>{{ loading ? '正在登录' : '进入工作空间' }}</span>
          <ArrowRight v-if="!loading" :size="17" />
        </button>
      </form>
      <p class="login-security"><ShieldCheck :size="14" /> 数据仅存储在本地工作空间</p>
    </section>
  </div>
</template>
