import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { useSessionStore } from './stores/session'
import { useReleaseStore } from './stores/release'
import './styles.css'

const pinia = createPinia()
const app = createApp(App)
app.use(pinia).use(router).mount('#app')

useReleaseStore(pinia).check()

router.isReady().then(async () => {
  const session = useSessionStore(pinia)
  if (!session.checked) await session.restore()
  session.applyPreferences(Boolean(session.user?.preferences?.compact))
  if (session.user?.preferences?.projectView) {
    localStorage.setItem('hub-project-view', session.user.preferences.projectView)
  }
  if (session.user?.preferences?.sorting) {
    localStorage.setItem('hub-project-sort', session.user.preferences.sorting)
  }
  if (!localStorage.getItem('hub-sidebar')) {
    localStorage.setItem('hub-sidebar', window.innerWidth < 1100 ? 'collapsed' : 'expanded')
  }
})
