import { createRouter, createWebHistory } from 'vue-router'
import { useSessionStore } from './stores/session'
import LoginView from './views/LoginView.vue'
import AppLayout from './layouts/AppLayout.vue'
import DashboardView from './views/DashboardView.vue'
import ProjectsView from './views/ProjectsView.vue'
import ProjectDetailView from './views/ProjectDetailView.vue'
import ProjectFormView from './views/ProjectFormView.vue'
import WorkspaceView from './views/WorkspaceView.vue'
import CategoriesView from './views/CategoriesView.vue'
import TagsView from './views/TagsView.vue'
import LocalProjectsView from './views/LocalProjectsView.vue'
import MonitoringView from './views/MonitoringView.vue'
import ResourcesView from './views/ResourcesView.vue'
import ActivityView from './views/ActivityView.vue'
import SettingsView from './views/SettingsView.vue'
import NotFoundView from './views/NotFoundView.vue'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    {
      path: '/workspace/:id?',
      name: 'workspace',
      component: WorkspaceView,
    },
    {
      path: '/',
      component: AppLayout,
      children: [
        { path: '', redirect: '/dashboard' },
        { path: 'dashboard', name: 'dashboard', component: DashboardView, meta: { title: '工作台' } },
        { path: 'projects', name: 'projects', component: ProjectsView, meta: { title: '全部项目' } },
        { path: 'projects/favorites', name: 'favorites', component: ProjectsView, meta: { title: '我的收藏' } },
        { path: 'projects/recent', name: 'recent', component: ProjectsView, meta: { title: '最近访问' } },
        { path: 'projects/archive', name: 'archive', component: ProjectsView, meta: { title: '项目归档' } },
        { path: 'projects/create', name: 'project-create', component: ProjectFormView, meta: { title: '新建项目' } },
        { path: 'projects/:id', name: 'project-detail', component: ProjectDetailView, meta: { title: '项目详情' } },
        { path: 'projects/:id/edit', name: 'project-edit', component: ProjectFormView, meta: { title: '编辑项目' } },
        { path: 'categories', name: 'categories', component: CategoriesView, meta: { title: '项目分类' } },
        { path: 'tags', name: 'tags', component: TagsView, meta: { title: '标签管理' } },
        { path: 'local-projects', name: 'local-projects', component: LocalProjectsView, meta: { title: '本地项目' } },
        { path: 'monitoring', name: 'monitoring', component: MonitoringView, meta: { title: '运行监控' } },
        { path: 'resources', name: 'resources', component: ResourcesView, meta: { title: '资源中心' } },
        { path: 'activity', name: 'activity', component: ActivityView, meta: { title: '项目动态' } },
        { path: 'settings', name: 'settings', component: SettingsView, meta: { title: '系统设置' } },
      ],
    },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFoundView, meta: { title: '页面不存在' } },
  ],
})

router.beforeEach(async (to) => {
  const session = useSessionStore()
  if (!session.checked) await session.restore()
  if (!to.meta.public && !session.user) return { name: 'login', query: { redirect: to.fullPath } }
  if (to.name === 'login' && session.user) return { name: 'dashboard' }
})

export default router
