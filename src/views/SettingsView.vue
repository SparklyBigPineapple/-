<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Bell, Database, KeyRound, Palette, Save, Shield, UserRound, WandSparkles,
} from 'lucide-vue-next'
import { api } from '../api'
import { useSessionStore } from '../stores/session'
import { useToastStore } from '../stores/toast'

const session = useSessionStore()
const toast = useToastStore()
const active = ref('profile')
const name = ref(session.user?.name ?? '')
const email = ref(session.user?.email ?? '')
const compact = ref(Boolean(session.user?.preferences?.compact))
const saving = ref(false)
const password = ref({ current: '', next: '', confirmation: '' })
const passwordSaving = ref(false)
const sections = [
  { value: 'profile', label: '个人资料', icon: UserRound },
  { value: 'appearance', label: '外观设置', icon: Palette },
  { value: 'security', label: '安全设置', icon: Shield },
  { value: 'data', label: '数据备份', icon: Database },
  { value: 'notifications', label: '通知偏好', icon: Bell },
]
const activeLabel = computed(() => sections.find((section) => section.value === active.value)?.label)

async function save() {
  const displayName = name.value.trim()
  if (!displayName) {
    active.value = 'profile'
    toast.show('显示名称不能为空', 'error')
    return
  }
  if (displayName.length > 40) {
    active.value = 'profile'
    toast.show('显示名称不能超过 40 个字符', 'error')
    return
  }
  saving.value = true
  try {
    const preferences = await api.updatePreferences({
        compact: compact.value,
        project_view: localStorage.getItem('hub-project-view') ?? 'grid',
        sorting: localStorage.getItem('hub-project-sort') ?? 'updated',
      })
    if (displayName !== session.user?.name) await session.updateName(displayName)
    session.setPreferences(preferences)
    localStorage.setItem('hub-project-view', preferences.projectView)
    localStorage.setItem('hub-project-sort', preferences.sorting)
    toast.show('设置已保存')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '设置保存失败', 'error')
  } finally {
    saving.value = false
  }
}

async function changePassword() {
  if (password.value.next !== password.value.confirmation) {
    toast.show('两次输入的新密码不一致', 'error')
    return
  }
  passwordSaving.value = true
  try {
    await api.changePassword(password.value.current, password.value.next)
    password.value = { current: '', next: '', confirmation: '' }
    toast.show('密码已更新')
  } catch (error) {
    toast.show(error instanceof Error ? error.message : '密码更新失败', 'error')
  } finally {
    passwordSaving.value = false
  }
}
</script>

<template>
  <div class="page settings-page">
    <header class="page-heading"><div><span class="page-eyebrow">PREFERENCES</span><h1>系统设置</h1><p>管理工作空间与个人偏好。</p></div><button class="primary-btn" :disabled="saving" @click="save"><Save :size="16" /> {{ saving ? '保存中' : '保存设置' }}</button></header>
    <div class="settings-layout">
      <nav class="settings-nav surface">
        <button v-for="section in sections" :key="section.value" :class="{ active: active === section.value }" @click="active = section.value"><component :is="section.icon" :size="16" />{{ section.label }}</button>
      </nav>
      <section class="surface settings-content">
        <div class="settings-heading"><h2>{{ activeLabel }}</h2><span>仅对当前工作空间生效</span></div>
        <div v-if="active === 'profile'" class="settings-form" role="form" aria-label="个人资料设置">
          <div class="settings-avatar"><span>{{ session.user?.name?.charAt(0) }}</span><button class="secondary-btn small" disabled title="头像上传将在后续版本开放">更换头像</button><small>头像上传将在后续版本开放</small></div>
          <label class="field"><span>显示名称</span><input v-model="name" /></label>
          <label class="field"><span>登录邮箱</span><input v-model="email" type="email" disabled /><small>账户邮箱暂不支持修改</small></label>
          <label class="field"><span>角色</span><input value="Owner · 全部权限" disabled /></label>
        </div>
        <div v-else-if="active === 'appearance'" class="settings-form" role="form" aria-label="外观设置">
          <div class="security-callout"><Palette :size="19" /><div><strong>浅色工作空间</strong><p>当前版本提供针对长时间工作优化的浅色界面。</p></div></div>
          <label class="switch-row"><span><strong>紧凑列表</strong><small>在项目表格中显示更小的行高</small></span><input v-model="compact" type="checkbox" class="switch" /></label>
        </div>
        <div v-else-if="active === 'security'" class="settings-form" role="form" aria-label="安全设置">
          <div class="security-callout"><Shield :size="19" /><div><strong>会话受到保护</strong><p>登录凭证使用 HttpOnly Cookie 保存，不会暴露给内嵌页面。</p></div></div>
          <label class="field"><span>当前密码</span><input v-model="password.current" type="password" autocomplete="current-password" placeholder="输入当前密码" /></label>
          <label class="field"><span>新密码</span><input v-model="password.next" type="password" autocomplete="new-password" placeholder="至少 8 个字符" /></label>
          <label class="field"><span>确认新密码</span><input v-model="password.confirmation" type="password" autocomplete="new-password" placeholder="再次输入新密码" /></label>
          <button class="secondary-btn" :disabled="passwordSaving || !password.current || password.next.length < 8" @click="changePassword"><KeyRound :size="15" /> {{ passwordSaving ? '更新中' : '更新密码' }}</button>
        </div>
        <div v-else-if="active === 'data'" class="settings-form" role="form" aria-label="数据备份">
          <div class="data-card"><Database :size="22" /><div><strong>本地 SQLite 数据库</strong><p>项目、分类、访问和健康检查记录均持久化到 data/project-hub.db。</p></div><span class="status-badge status-running compact"><i class="status-dot" />已连接</span></div>
          <button class="secondary-btn" disabled title="数据快照功能尚未实现"><WandSparkles :size="15" /> 创建数据快照 · 尚未开放</button>
        </div>
        <div v-else class="settings-form" role="form" aria-label="通知偏好">
          <label class="switch-row"><span><strong>健康状态提醒</strong><small>通知偏好尚未实现；运行状态会在工作台和监控页面显示</small></span><input type="checkbox" class="switch" checked disabled /></label>
          <label class="switch-row"><span><strong>最近访问</strong><small>最近访问记录目前自动开启，通知偏好尚未实现</small></span><input type="checkbox" class="switch" checked disabled /></label>
        </div>
      </section>
    </div>
  </div>
</template>
