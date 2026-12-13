import Fastify from 'fastify'
import { createUserRepository } from './users/repository.js'
import { registerTelegramRoutes } from './telegram/routes.js'
import { createWorkspaceRepository } from './workspaces/repository.js'
import { registerWorkspaceRoutes } from './workspaces/routes.js'

export function buildApp({
  botToken = process.env.TELEGRAM_BOT_TOKEN,
  adminTelegramId = process.env.ADMIN_TELEGRAM_ID || '',
  adminUsername = process.env.ADMIN_TELEGRAM_USERNAME || 'helloskills',
  userDbPath = process.env.USER_DB_PATH || 'data/users.sqlite',
  workspaceDbPath = process.env.WORKSPACE_DB_PATH || 'data/workspaces.sqlite',
} = {}) {
  const app = Fastify({ logger: true, bodyLimit: 12_000_000 })
  const users = createUserRepository(userDbPath)
  const workspaces = createWorkspaceRepository(workspaceDbPath)

  app.addHook('onClose', async () => { users.close(); workspaces.close() })
  app.get('/api/health', async () => ({ ok: true }))
  app.register(registerTelegramRoutes, { prefix: '/api/telegram', botToken, users, adminTelegramId, adminUsername })
  app.register(registerWorkspaceRoutes, { prefix: '/api/workspace', botToken, workspaces })

  return app
}
