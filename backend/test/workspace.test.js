import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { buildApp } from '../src/app.js'

function signedInitData(token) {
  const fields = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 7, first_name: 'Test' }) })
  const check = [...fields.keys()].sort().map(key => `${key}=${fields.get(key)}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  fields.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
  return fields.toString()
}

test('workspace requires Telegram signature and saves user data', async () => {
  const app = buildApp({ botToken: 'test-token', userDbPath: ':memory:', workspaceDbPath: ':memory:' })
  try {
    const unauthorized = await app.inject({ method: 'GET', url: '/api/workspace/' })
    assert.equal(unauthorized.statusCode, 401)
    const headers = { 'x-telegram-init-data': signedInitData('test-token') }
    const empty = await app.inject({ method: 'GET', url: '/api/workspace/', headers })
    assert.equal(empty.json().data, null)
    const data = {
      topics: [{ id: 'topic-1', title: 'План', notes: [{ id: 'note-1', title: 'Шаг', text: 'Текст' }] }],
      completed: ['note-1'], positions: { 'topic-1': { x: 120, y: 80 } }, savedAt: 123,
      standaloneNotes: [{ id: 'solo-1', title: 'Отдельно', text: '' }],
      orbitSlots: ['topic-1', null, 'solo-1', null, null],
      treePreferences: { pinned: ['note-1', 'topic-1'], order: { topics: ['topic-1'], 'topic:topic-1': ['note-1'], standalone: ['solo-1'] } },
    }
    const saved = await app.inject({ method: 'PUT', url: '/api/workspace/', headers, payload: data })
    assert.equal(saved.statusCode, 200)
    const loaded = await app.inject({ method: 'GET', url: '/api/workspace/', headers })
    assert.deepEqual(loaded.json().data, data)
  } finally {
    await app.close()
  }
})
