import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const migrations = [`
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY NOT NULL,
    email_key TEXT NOT NULL UNIQUE
  );
  CREATE TABLE boards (
    account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id),
    revision INTEGER NOT NULL DEFAULT 0,
    snapshot TEXT,
    updated_at INTEGER
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_account ON sessions(account_id);
  CREATE INDEX sessions_expiry ON sessions(expires_at);
  CREATE TABLE challenges (
    id TEXT PRIMARY KEY NOT NULL,
    email_key TEXT NOT NULL,
    browser_hash TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    retain_until INTEGER NOT NULL
  );
  CREATE INDEX challenges_retention ON challenges(retain_until);
  CREATE TABLE limits (
    scope TEXT NOT NULL,
    key TEXT NOT NULL,
    count INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (scope, key)
  );
  CREATE INDEX limits_expiry ON limits(expires_at);
  CREATE TABLE failed_codes (
    email_key TEXT NOT NULL,
    source_key TEXT NOT NULL,
    attempted_at INTEGER NOT NULL
  );
  CREATE INDEX failed_codes_pair ON failed_codes(email_key, source_key, attempted_at);
  CREATE INDEX failed_codes_expiry ON failed_codes(attempted_at);
  CREATE TABLE blocks (
    email_key TEXT NOT NULL,
    source_key TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (email_key, source_key)
  );
  CREATE INDEX blocks_expiry ON blocks(expires_at);
`, `
  ALTER TABLE accounts RENAME COLUMN email_key TO login_key;
  CREATE TABLE telegram_login_attempts (
    state_hash TEXT PRIMARY KEY NOT NULL,
    browser_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX telegram_login_expiry ON telegram_login_attempts(expires_at);
`]

export function createWebWorkspaceRepository(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON')

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  try {
    transaction(() => {
      const { user_version: version } = db.prepare('PRAGMA user_version').get()
      if (version > migrations.length) throw new Error('Unsupported web workspace database version')
      for (let index = version; index < migrations.length; index += 1) {
        db.exec(migrations[index])
        db.exec(`PRAGMA user_version = ${index + 1}`)
      }
    })
  } catch (error) {
    db.close()
    throw error
  }

  const readSession = db.prepare(`
    SELECT sessions.account_id, accounts.login_key
    FROM sessions JOIN accounts ON accounts.id = sessions.account_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `)
  const extendSession = db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
  const addSession = db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
  const revokeSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?')
  const revokeOthers = db.prepare('DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?')
  const readBoard = db.prepare('SELECT snapshot, revision FROM boards WHERE account_id = ?')
  const writeBoard = db.prepare(`
    UPDATE boards SET snapshot = ?, updated_at = ?, revision = revision + 1 WHERE account_id = ? AND revision = ?
  `)
  const addAccount = db.prepare('INSERT INTO accounts (id, login_key) VALUES (?, ?) ON CONFLICT(login_key) DO NOTHING')
  const findAccount = db.prepare('SELECT id FROM accounts WHERE login_key = ?')
  const addBoard = db.prepare('INSERT INTO boards (account_id) VALUES (?) ON CONFLICT(account_id) DO NOTHING')
  const addTelegramAttempt = db.prepare('INSERT INTO telegram_login_attempts VALUES (?, ?, ?)')
  const deleteTelegramAttempt = db.prepare('DELETE FROM telegram_login_attempts WHERE state_hash = ? AND browser_hash = ? AND expires_at > ?')
  const readChallenge = db.prepare('SELECT * FROM challenges WHERE id = ? AND browser_hash = ? AND retain_until > ?')
  const writeChallenge = db.prepare(`
    INSERT INTO challenges (id, email_key, browser_hash, code_hash, status, expires_at, retain_until)
    VALUES (?, ?, ?, ?, 'pending', ?, ?)
    ON CONFLICT(id) DO UPDATE SET code_hash = excluded.code_hash, status = 'pending',
      expires_at = excluded.expires_at, retain_until = excluded.retain_until
  `)
  const updateChallenge = db.prepare('UPDATE challenges SET status = ? WHERE id = ? AND code_hash = ?')
  const consumeChallenge = db.prepare("UPDATE challenges SET status = 'consumed' WHERE id = ?")
  const readLimit = db.prepare('SELECT count, expires_at FROM limits WHERE scope = ? AND key = ? AND expires_at > ?')
  const writeLimit = db.prepare(`
    INSERT INTO limits (scope, key, count, expires_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(scope, key) DO UPDATE SET count = excluded.count, expires_at = excluded.expires_at
  `)
  const recordFailure = db.prepare('INSERT INTO failed_codes VALUES (?, ?, ?)')
  const countFailures = db.prepare(`
    SELECT count(*) AS count FROM failed_codes WHERE email_key = ? AND source_key = ? AND attempted_at > ?
  `)
  const readBlock = db.prepare('SELECT expires_at FROM blocks WHERE email_key = ? AND source_key = ? AND expires_at > ?')
  const writeBlock = db.prepare(`
    INSERT INTO blocks VALUES (?, ?, ?) ON CONFLICT(email_key, source_key) DO UPDATE SET expires_at = excluded.expires_at
  `)
  const cleanup = [
    db.prepare('DELETE FROM telegram_login_attempts WHERE expires_at <= ?'),
    db.prepare('DELETE FROM challenges WHERE retain_until <= ?'),
    db.prepare('DELETE FROM limits WHERE expires_at <= ?'),
    db.prepare('DELETE FROM blocks WHERE expires_at <= ?'),
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  ]
  const cleanupFailures = db.prepare('DELETE FROM failed_codes WHERE attempted_at <= ?')

  return {
    transaction,
    close: () => db.close(),
    cleanup(now, hour) {
      transaction(() => {
        for (const statement of cleanup) statement.run(now)
        cleanupFailures.run(now - hour)
      })
    },
    getSession: (token, now) => token && readSession.get(token, now),
    extendSession: (token, expiry) => extendSession.run(expiry, token),
    openSession(loginKey, accountId, token, expiry, previousToken) {
      addAccount.run(accountId, loginKey)
      const { id } = findAccount.get(loginKey)
      addBoard.run(id)
      addSession.run(token, id, expiry)
      if (previousToken) revokeSession.run(previousToken)
      return id
    },
    revoke: (token) => revokeSession.run(token),
    revokeOthers: (accountId, token) => revokeOthers.run(accountId, token),
    prepareTelegramLogin: (state, browser, expiry) => addTelegramAttempt.run(state, browser, expiry),
    consumeTelegramLogin: (state, browser, time) => deleteTelegramAttempt.run(state, browser, time).changes === 1,
    getBoard(accountId) {
      const { revision, snapshot } = readBoard.get(accountId)
      return { revision, data: snapshot === null ? null : JSON.parse(snapshot) }
    },
    saveBoard: (accountId, revision, data, now) => writeBoard.run(JSON.stringify(data), now, accountId, revision).changes === 1,
    getChallenge: (id, browser, now) => browser && readChallenge.get(id, browser, now),
    reserveChallenge: (id, email, browser, code, expiry, retainUntil) => writeChallenge.run(id, email, browser, code, expiry, retainUntil),
    setChallengeStatus: (id, code, status) => updateChallenge.run(status, id, code),
    consumeChallenge: (id) => consumeChallenge.run(id),
    chargeLimits(entries, now) {
      const counters = entries.map(({ scope, key, window }) =>
        readLimit.get(scope, key, now) ?? { count: 0, expires_at: now + window })
      const retryAt = Math.max(0, ...counters.map((counter, index) =>
        counter.count < entries[index].max ? 0 : counter.expires_at))
      if (retryAt) return retryAt
      entries.forEach(({ scope, key }, index) => {
        const counter = counters[index]
        writeLimit.run(scope, key, counter.count + 1, counter.expires_at)
      })
      return 0
    },
    blockedUntil: (email, source, now) => readBlock.get(email, source, now)?.expires_at ?? 0,
    failCode(email, source, now, hour) {
      recordFailure.run(email, source, now)
      if (countFailures.get(email, source, now - hour).count < 5) return 0
      const blockedUntil = now + hour
      writeBlock.run(email, source, blockedUntil)
      return blockedUntil
    },
  }
}
