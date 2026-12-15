import assert from 'node:assert/strict'
import test from 'node:test'
import { buildApp } from '../src/app.js'
import { createStatsRepository } from '../src/stats/repository.js'

test('daily aggregate activity stores only totals and has no account or workspace API', async () => {
  const app = buildApp({ statsDbPath: ':memory:' })
  try {
    const empty = await app.inject({ method: 'GET', url: '/api/stats/' })
    assert.deepEqual(empty.json(), { today: 0 })

    const first = await app.inject({ method: 'POST', url: '/api/stats/active-device' })
    assert.equal(first.json().today, 1)
    const second = await app.inject({ method: 'POST', url: '/api/stats/active-device' })
    assert.equal(second.json().today, 2)
    assert.deepEqual((await app.inject({ method: 'GET', url: '/api/stats/' })).json(), { today: 2 })

    assert.equal((await app.inject({ method: 'GET', url: '/api/workspace/' })).statusCode, 404)
    assert.equal((await app.inject({ method: 'POST', url: '/api/telegram/login' })).statusCode, 404)
  } finally {
    await app.close()
  }
})

test('daily aggregate drops the previous day when the next day is counted', () => {
  const stats = createStatsRepository(':memory:')
  try {
    assert.deepEqual(stats.incrementDailyDevices('2026-12-14'), { today: 1 })
    assert.deepEqual(stats.incrementDailyDevices('2026-12-15'), { today: 1 })
    assert.deepEqual(stats.getSummary('2026-12-14'), { today: 0 })
  } finally {
    stats.close()
  }
})
