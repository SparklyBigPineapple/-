import type {
  Activity, Category, DashboardData, HealthCheck, Project, ProjectResource, ProjectTag, ServiceHealth,
  Tag, User,
} from './types'

function withTagDefaults<T extends { tag_details?: ProjectTag[]; tags?: string[] }>(project: T) {
  return {
    ...project,
    tags: Array.isArray(project.tags) ? project.tags : [],
    tag_details: Array.isArray(project.tag_details) ? project.tag_details : [],
  }
}

function normalizeDashboard(data: DashboardData): DashboardData {
  return {
    ...data,
    featured: (data.featured ?? []).map(withTagDefaults),
    recent: (data.recent ?? []).map(withTagDefaults),
  }
}

async function request<T>(url: string, init: RequestInit = {}, allowAnonymous = false): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  })
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && !url.includes('/auth/')) window.dispatchEvent(new Event('hub:unauthorized'))
    const error = new Error(data.message ?? '请求失败，请稍后重试') as Error & { status?: number; anonymous?: boolean }
    error.status = response.status
    error.anonymous = allowAnonymous
    throw error
  }
  return data as T
}

export const api = {
  health: () => request<ServiceHealth>('/api/health', {}, true),
  me: () => request<User | undefined>('/api/auth/me', {}, true),
  login: (email: string, password: string) => request<User>('/api/auth/login', {
    method: 'POST', body: JSON.stringify({ email, password }),
  }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  updateProfile: (name: string) => request<User>('/api/profile', {
    method: 'PATCH', body: JSON.stringify({ name }),
  }),
  changePassword: (currentPassword: string, newPassword: string) => request<{ message: string }>('/api/profile/password', {
    method: 'PATCH', body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  }),
  updatePreferences: (data: { compact: boolean; project_view: string; sorting: string }) => request<{
    compact: boolean; projectView: 'grid' | 'list' | 'compact'; sorting: 'updated' | 'name' | 'status'
  }>('/api/preferences', { method: 'PATCH', body: JSON.stringify(data) }),
  dashboard: () => request<DashboardData>('/api/dashboard').then(normalizeDashboard),
  projects: (params: Record<string, string> = {}) => request<Project[]>(`/api/projects?${new URLSearchParams(params)}`)
    .then((projects) => (projects ?? []).map(withTagDefaults)),
  project: (id: number | string) => request<Project>(`/api/projects/${id}`).then(withTagDefaults),
  createProject: (data: Partial<Project> & { tag_ids?: number[] }) => request<Project>('/api/projects', {
    method: 'POST', body: JSON.stringify(data),
  }).then(withTagDefaults),
  updateProject: (id: number | string, data: Partial<Project> & { tag_ids?: number[] }) => request<Project>(`/api/projects/${id}`, {
    method: 'PUT', body: JSON.stringify(data),
  }).then(withTagDefaults),
  projectTags: (id: number | string) => request<ProjectTag[]>(`/api/projects/${id}/tags`),
  updateProjectTags: (id: number | string, tagIds: number[]) => request<ProjectTag[]>(`/api/projects/${id}/tags`, {
    method: 'PUT', body: JSON.stringify({ tag_ids: tagIds }),
  }),
  favorite: (id: number) => request<Project>(`/api/projects/${id}/favorite`, { method: 'PATCH' }).then(withTagDefaults),
  archive: (id: number) => request<Project>(`/api/projects/${id}/archive`, { method: 'PATCH' }).then(withTagDefaults),
  deleteProject: (id: number) => request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  openProject: (id: number) => request<void>(`/api/projects/${id}/open`, { method: 'POST' }),
  check: (id: number) => request<HealthCheck>(`/api/projects/${id}/check`, { method: 'POST' }),
  categories: () => request<Category[]>('/api/categories'),
  createCategory: (data: Partial<Category>) => request<Category>('/api/categories', {
    method: 'POST', body: JSON.stringify(data),
  }),
  updateCategory: (id: number, data: Partial<Category>) => request<Category>(`/api/categories/${id}`, {
    method: 'PUT', body: JSON.stringify(data),
  }),
  deleteCategory: (id: number) => request<void>(`/api/categories/${id}`, { method: 'DELETE' }),
  tags: (q = '') => request<Tag[]>(`/api/tags${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  tag: (id: number | string) => request<Tag>(`/api/tags/${id}`),
  createTag: (data: { name: string; color: string; description?: string }) => request<Tag>('/api/tags', {
    method: 'POST', body: JSON.stringify(data),
  }),
  updateTag: (id: number, data: { name: string; color: string; description?: string }) => request<Tag>(`/api/tags/${id}`, {
    method: 'PUT', body: JSON.stringify(data),
  }),
  deleteTag: (id: number) => request<void>(`/api/tags/${id}`, { method: 'DELETE' }),
  tagProjects: (id: number | string) => request<Project[]>(`/api/tags/${id}/projects`)
    .then((projects) => (projects ?? []).map(withTagDefaults)),
  resources: () => request<ProjectResource[]>('/api/resources'),
  addResource: (id: number, data: Partial<ProjectResource>) => request<ProjectResource>(`/api/projects/${id}/resources`, {
    method: 'POST', body: JSON.stringify(data),
  }),
  updateResource: (id: number, data: Partial<ProjectResource>) => request<ProjectResource>(`/api/resources/${id}`, {
    method: 'PUT', body: JSON.stringify(data),
  }),
  deleteResource: (id: number) => request<void>(`/api/resources/${id}`, { method: 'DELETE' }),
  monitoring: () => request<{
    projects: Project[]; history: (HealthCheck & { project_name: string })[]; summary: Record<string, number>
  }>('/api/monitoring'),
  activity: () => request<Activity[]>('/api/activity'),
}
