import Fastify from 'fastify'
import { createUserRepository } from './users/repository.js'
import { registerTelegramRoutes } from './telegram/routes.js'

export function buildApp({
  botToken = process.env.TELEGRAM_BOT_TOKEN,
  userDbPath = process.env.USER_DB_PATH || 'data/users.sqlite',
} = {}) {
  const app = Fastify({ logger: true, bodyLimit: 16_384 })
  const users = createUserRepository(userDbPath)

  app.addHook('onClose', async () => users.close())
  app.get('/api/health', async () => ({ ok: true }))
  app.register(registerTelegramRoutes, { prefix: '/api/telegram', botToken, users })

  return app
}
