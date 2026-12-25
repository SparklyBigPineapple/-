import Database from 'better-sqlite3'

const database = new Database('data/project-hub.db')

const failedSmokes = database.prepare(`
  SELECT id FROM projects
  WHERE (
      name = '验收测试项目'
      OR name LIKE '验收测试项目-%'
    )
    AND project_code LIKE '%CHECK-%'
    AND created_at < datetime('now', '-2 minutes')
    AND default_url IN (
      'http://127.0.0.1:5173/',
      'http://127.0.0.1:4177/'
    )
    AND (
      description IN (
      'diagnostic-persist',
      '验证真实项目创建、编辑与持久化链路。',
      '已验证项目创建、编辑、保存与详情展示。'
      )
      OR description LIKE '已验证项目创建、编辑、保存与详情展示。%'
    )
`).all() as { id: number }[]

const failedCategories = database.prepare("SELECT id FROM categories WHERE name LIKE '验收分类-%'").all() as { id: number }[]

database.transaction(() => {
  for (const project of failedSmokes) {
    database.prepare('DELETE FROM projects WHERE id = ?').run(project.id)
  }
  for (const category of failedCategories) {
    database.prepare('DELETE FROM categories WHERE id = ?').run(category.id)
  }
})()

const remainingTestProjects = database.prepare("SELECT count(*) AS count FROM projects WHERE name LIKE '验收测试项目%'").get() as { count: number }
const remainingTestCategories = database.prepare("SELECT count(*) AS count FROM categories WHERE name LIKE '验收分类-%'").get() as { count: number }

database.close()
console.log(`Cleaned ${failedSmokes.length} failed smoke projects and ${failedCategories.length} test categories.`)
console.log(`Remaining: ${remainingTestProjects.count} test projects and ${remainingTestCategories.count} test categories.`)
