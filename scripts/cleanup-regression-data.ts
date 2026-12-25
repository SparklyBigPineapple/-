import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const execute = process.argv.includes("--execute");
const databasePath = path.resolve(process.argv[2] ?? "data/project-hub.db");
const database = new Database(databasePath, { fileMustExist: true });

try {
  const tableNames = new Set(
    database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name),
  );
  const migrate = () => {
    if (tableNames.has("project_tags")) {
      database.exec(
        `DELETE FROM project_tags
         WHERE project_id IN (
           SELECT id FROM projects
           WHERE name LIKE 'UI 回归项目 %'
              OR project_code LIKE 'UI-MXX%'
              OR project_code LIKE 'UI-E2E-%'
         )
         OR tag_id IN (
           SELECT id FROM tags
           WHERE name LIKE 'UI标签-%'
              OR description IN ('隔离回归标签', '已验证的标签描述')
         )`,
      );
    }
    if (tableNames.has("projects")) {
      database.exec(
        `DELETE FROM projects
         WHERE name LIKE 'UI 回归项目 %'
            OR project_code LIKE 'UI-MXX%'
            OR project_code LIKE 'UI-E2E-%'`,
      );
    }
    if (tableNames.has("tags")) {
      database.exec(
        `DELETE FROM tags
         WHERE name LIKE 'UI标签-%'
            OR description IN ('隔离回归标签', '已验证的标签描述')`,
      );
    }
    if (tableNames.has("categories")) {
      database.exec("DELETE FROM categories WHERE name LIKE 'UI分类-%'");
    }
  };

  if (execute) {
    const backupDirectory = path.resolve("data/backups");
    fs.mkdirSync(backupDirectory, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupPath = path.join(
      backupDirectory,
      `project-hub-before-regression-cleanup-${timestamp}.db`,
    );
    await database.backup(backupPath);

    const backup = new Database(backupPath, { readonly: true });
    try {
      const integrity = (
        backup.prepare("PRAGMA integrity_check").get() as {
          integrity_check: string;
        }
      ).integrity_check;
      if (integrity !== "ok") {
        throw new Error(`Backup integrity check failed: ${integrity}`);
      }
    } finally {
      backup.close();
    }

    const transaction = database.transaction(migrate);
    transaction();
    console.log(
      JSON.stringify(
        {
          backup: backupPath,
          integrity: (
            database.prepare("PRAGMA integrity_check").get() as {
              integrity_check: string;
            }
          ).integrity_check,
          foreignKeyViolations: database
            .prepare("PRAGMA foreign_key_check")
            .all(),
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          database: databasePath,
          projectCount: Number(
            (
              database
                .prepare(
                  `SELECT COUNT(*) AS count FROM projects
                   WHERE name LIKE 'UI 回归项目 %'
                      OR project_code LIKE 'UI-MXX%'
                      OR project_code LIKE 'UI-E2E-%'`,
                )
                .get() as { count: number }
            ).count,
          ),
          tagCount: Number(
            (
              database
                .prepare(
                  `SELECT COUNT(*) AS count FROM tags
                   WHERE name LIKE 'UI标签-%'
                      OR description IN ('隔离回归标签', '已验证的标签描述')`,
                )
                .get() as { count: number }
            ).count,
          ),
          categoryCount: Number(
            (
              database
                .prepare(
                  "SELECT COUNT(*) AS count FROM categories WHERE name LIKE 'UI分类-%'",
                )
                .get() as { count: number }
            ).count,
          ),
        },
        null,
        2,
      ),
    );
  }
} finally {
  database.close();
}
