import Fastify from 'fastify'
import { createUserRepository } from './users/repository.js'
import { registerTelegramRoutes } from './telegram/routes.js'
import { createWorkspaceRepository } from './workspaces/repository.js'
import { registerWorkspaceRoutes } from './workspaces/routes.js'
import { registerWebWorkspace } from './web-workspace/index.js'

export function buildApp({
  botToken = process.env.TELEGRAM_BOT_TOKEN,
  userDbPath = process.env.USER_DB_PATH || 'data/users.sqlite',
  workspaceDbPath = process.env.WORKSPACE_DB_PATH || 'data/workspaces.sqlite',
  webWorkspaceEnabled = process.env.WEB_WORKSPACE_ENABLED === '1',
  webWorkspace = {},
  logger = true,
} = {}) {
  const proxy = webWorkspace.trustProxy ?? process.env.WEB_WORKSPACE_TRUST_PROXY
  const trustProxy = proxy === '1' ? 1 : proxy === '0' ? false : proxy || false
  const app = Fastify({
    logger,
    bodyLimit: 12_000_000,
    trustProxy: webWorkspaceEnabled ? trustProxy : false,
  })
  const users = createUserRepository(userDbPath)
  const workspaces = createWorkspaceRepository(workspaceDbPath)

  app.addHook('onClose', async () => { users.close(); workspaces.close() })
  app.get('/api/health', async () => ({ ok: true }))
  app.register(registerTelegramRoutes, { prefix: '/api/telegram', botToken, users })
  app.register(registerWorkspaceRoutes, { prefix: '/api/workspace', botToken, workspaces })
  if (webWorkspaceEnabled) app.register(registerWebWorkspace, { ...webWorkspace, prefix: '/api/web-workspace' })

  return app
}
