import Fastify from 'fastify'
import { createStatsRepository } from './stats/repository.js'
import { registerStatsRoutes } from './stats/routes.js'

export function buildApp({
  statsDbPath = process.env.STATS_DB_PATH || 'data/stats.sqlite',
} = {}) {
  const app = Fastify({ logger: false, bodyLimit: 1024 })
  const stats = createStatsRepository(statsDbPath)

  app.addHook('onClose', async () => { stats.close() })
  app.get('/api/health', async () => ({ ok: true }))
  app.register(registerStatsRoutes, { prefix: '/api/stats', stats })

  return app
}
