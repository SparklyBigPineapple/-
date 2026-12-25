import Database from "better-sqlite3";
import path from "node:path";

const database = new Database(
  path.resolve(process.argv[2] ?? "data/project-hub.db"),
  { readonly: true, fileMustExist: true },
);

try {
  const tables = new Set(
    database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name),
  );
  const projectColumns = new Set(
    (
      database.prepare("PRAGMA table_info(projects)").all() as Array<{
        name: string;
      }>
    ).map((row) => row.name),
  );
  const searchableColumns = ["name", "code", "project_code", "slug"].filter(
    (column) => projectColumns.has(column),
  );
  const selectedColumns = [
    "id",
    "name",
    ...(projectColumns.has("code") ? ["code"] : []),
    ...(projectColumns.has("project_code") ? ["project_code"] : []),
    ...(projectColumns.has("description") ? ["description"] : []),
    ...(projectColumns.has("local_path") ? ["local_path"] : []),
    ...(projectColumns.has("created_at") ? ["created_at"] : []),
  ];
  const needle = `%${process.argv[3] ?? "MXX9EKA8"}%`;
  const projects = database
    .prepare(
      `SELECT ${selectedColumns.join(", ")}
       FROM projects
       WHERE ${searchableColumns.map((column) => `${column} LIKE ?`).join(" OR ")}`,
    )
    .all(...searchableColumns.map(() => needle));
  const tags = tables.has("tags")
    ? database.prepare("SELECT id, name, description FROM tags").all()
    : [];
  const categories = tables.has("categories")
    ? database.prepare("SELECT id, name FROM categories").all()
    : [];

  console.log(JSON.stringify({ projects, tags, categories }, null, 2));
} finally {
  database.close();
}
