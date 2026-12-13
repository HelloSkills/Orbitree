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
      created_at TEXT NOT NULL,
      last_login_at TEXT,
      active_until TEXT
    );
  `)

  const columns = new Set(db.prepare('PRAGMA table_info(users)').all().map((column) => column.name))
  if (!columns.has('last_login_at')) db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT')
  if (!columns.has('active_until')) db.exec('ALTER TABLE users ADD COLUMN active_until TEXT')

  const register = db.prepare(`
    INSERT INTO users (telegram_id, profile_json, created_at, last_login_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (telegram_id) DO UPDATE SET
      profile_json = excluded.profile_json,
      last_login_at = excluded.last_login_at
  `)
  const activity = db.prepare('UPDATE users SET active_until = ? WHERE telegram_id = ?')
  const list = db.prepare(`
    SELECT telegram_id AS id, profile_json, last_login_at AS lastLoginAt, active_until AS activeUntil
    FROM users ORDER BY last_login_at DESC, telegram_id
  `)

  return {
    // TODO: swap this repository for PostgreSQL when server data is shared across instances.
    async registerIfNew(profile) {
      const now = new Date().toISOString()
      const existed = Boolean(db.prepare('SELECT 1 FROM users WHERE telegram_id = ?').get(profile.id))
      register.run(profile.id, JSON.stringify(profile), now, now)
      return !existed
    },
    markActive(userId, now = new Date()) {
      const expiresAt = new Date(now.getTime() + 90_000).toISOString()
      activity.run(expiresAt, userId)
    },
    listForAdmin(now = new Date()) {
      const nowMs = now.getTime()
      return list.all().map((row) => {
        let profile = {}
        try { profile = JSON.parse(row.profile_json) } catch { /* tolerate legacy profile rows */ }
        return {
          id: row.id,
          username: typeof profile.username === 'string' ? profile.username : '',
          firstName: typeof profile.first_name === 'string' ? profile.first_name : '',
          lastLoginAt: row.lastLoginAt,
          active: Boolean(row.activeUntil && Date.parse(row.activeUntil) > nowMs),
        }
      })
    },
    close() {
      db.close()
    },
  }
}
