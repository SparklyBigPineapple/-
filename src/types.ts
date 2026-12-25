export type ProjectStatus = 'RUNNING' | 'STOPPED' | 'UNREACHABLE' | 'UNKNOWN' | 'MAINTENANCE' | 'ARCHIVED'
export type SourceType = 'LOCAL' | 'SERVER' | 'EXTERNAL'

export interface User {
  id: number
  name: string
  email: string
  preferences?: {
    compact?: boolean
    projectView?: 'grid' | 'list' | 'compact'
    sorting?: 'updated' | 'name' | 'status'
  }
}

export interface Category {
  id: number
  name: string
  color: string
  icon: string
  project_count: number
}

export interface Tag {
  id: number
  name: string
  normalized_name: string
  color: string
  description: string
  project_count: number
  created_at: string
  updated_at: string
}

export interface ProjectTag {
  id: number
  name: string
  normalized_name: string
  color: string
}

export interface Project {
  id: number
  project_code: string
  name: string
  description: string
  category_id: number | null
  category_name: string | null
  category_color: string | null
  project_type: string
  source_type: SourceType
  tech_stack: string[]
  tags: string[]
  tag_ids?: number[]
  tag_details: ProjectTag[]
  git_url: string
  default_url: string
  local_path: string
  start_command: string
  environment: string
  status: ProjectStatus
  response_time: number | null
  favorite: boolean
  featured: boolean
  archived: boolean
  embed_mode: 'AUTO' | 'NEW_WINDOW'
  last_opened_at: string | null
  checked_at: string | null
  created_at: string
  updated_at: string
  resource_count?: number
  resources?: ProjectResource[]
  checks?: HealthCheck[]
}

export interface ProjectResource {
  id: number
  project_id: number
  project_name?: string
  title: string
  type: string
  url: string
  created_at: string
}

export interface HealthCheck {
  id: number
  project_id: number
  status: ProjectStatus
  response_time: number | null
  http_status: number | null
  detail?: string
  checked_at: string
}

export interface ServiceHealth {
  status: 'ok' | 'unavailable'
  service: string
  version: string
  build_id: string
  database: {
    connected: boolean
    project_count?: number
  }
  timestamp: string
}

export interface Activity {
  id: number
  project_id: number | null
  project_name: string | null
  action: string
  detail: string
  created_at: string
}

export interface DashboardData {
  stats: {
    total: number
    running: number
    local: number
    server: number
    abnormal: number
    favorites: number
  }
  featured: Project[]
  recent: Project[]
  activity: Activity[]
  categories: Category[]
}
