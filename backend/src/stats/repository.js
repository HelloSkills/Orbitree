import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function createStatsRepository(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS daily_activity (
      day TEXT PRIMARY KEY,
      devices INTEGER NOT NULL CHECK (devices >= 0)
    );
  `)
  const increment = db.prepare(`
    INSERT INTO daily_activity (day, devices) VALUES (?, 1)
    ON CONFLICT (day) DO UPDATE SET devices = devices + 1
  `)
  const prune = db.prepare('DELETE FROM daily_activity WHERE day <> ?')
  const read = db.prepare('SELECT devices FROM daily_activity WHERE day = ?')
  const getToday = (day) => ({ today: read.get(day)?.devices ?? 0 })

  return {
    incrementDailyDevices(day = new Date().toISOString().slice(0, 10)) {
      prune.run(day)
      increment.run(day)
      return getToday(day)
    },
    getSummary(day = new Date().toISOString().slice(0, 10)) {
      return getToday(day)
    },
    close() { db.close() },
  }
}
