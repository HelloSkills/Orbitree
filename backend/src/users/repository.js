import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function createUserRepository(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      telegram_id INTEGER PRIMARY KEY,
      profile_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `)

  const insert = db.prepare(`
    INSERT INTO users (telegram_id, profile_json, created_at)
    VALUES (?, ?, ?)
    ON CONFLICT (telegram_id) DO NOTHING
  `)

  return {
    // TODO: swap this repository for PostgreSQL when server data is shared across instances.
    async registerIfNew(profile) {
      const result = insert.run(profile.id, JSON.stringify(profile), new Date().toISOString())
      return result.changes === 1
    },
    close() {
      db.close()
    },
  }
}
