import Database from "better-sqlite3";
import path from "node:path";

const databasePath = path.resolve(
  process.argv[2] ?? "data/project-hub.db",
);
const database = new Database(databasePath, {
  readonly: true,
  fileMustExist: true,
});

try {
  const tables = new Set(
    database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name),
  );
  const count = (table: string) => {
    if (!tables.has(table)) return null;
    const row = database
      .prepare(`SELECT COUNT(*) AS count FROM "${table}"`)
      .get() as { count: number };
    return row.count;
  };

  const result = {
    integrity: (
      database.prepare("PRAGMA integrity_check").get() as {
        integrity_check: string;
      }
    ).integrity_check,
    foreignKeyViolations: database.prepare("PRAGMA foreign_key_check").all(),
    projects: count("projects"),
    tags: count("tags"),
    projectTags: count("project_tags"),
    resources: count("resources"),
    resourceTableExists: tables.has("resources"),
  };

  console.log(JSON.stringify(result, null, 2));
} finally {
  database.close();
}
