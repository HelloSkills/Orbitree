import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function createWorkspaceRepository(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS workspaces (
      telegram_id INTEGER PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
  const read = db.prepare('SELECT data_json FROM workspaces WHERE telegram_id = ?')
  const write = db.prepare(`
    INSERT INTO workspaces (telegram_id, data_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (telegram_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at
  `)
  return {
    get(userId) {
      const row = read.get(userId)
      return row ? JSON.parse(row.data_json) : null
    },
    put(userId, data) {
      write.run(userId, JSON.stringify(data), new Date().toISOString())
    },
    close() { db.close() },
  }
}
