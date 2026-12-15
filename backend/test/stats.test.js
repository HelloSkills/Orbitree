import assert from 'node:assert/strict'
import test from 'node:test'
import { buildApp } from '../src/app.js'

test('backend exposes health only and has no personal data or analytics APIs', async () => {
  const app = buildApp()
  try {
    assert.deepEqual((await app.inject({ method: 'GET', url: '/api/health' })).json(), { ok: true })
    assert.equal((await app.inject({ method: 'GET', url: '/api/stats/' })).statusCode, 404)
    assert.equal((await app.inject({ method: 'POST', url: '/api/stats/active-device' })).statusCode, 404)
    assert.equal((await app.inject({ method: 'GET', url: '/api/workspace/' })).statusCode, 404)
    assert.equal((await app.inject({ method: 'POST', url: '/api/telegram/login' })).statusCode, 404)
  } finally {
    await app.close()
  }
})
