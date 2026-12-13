import { verifyInitData } from './verify-init-data.js'

export async function registerTelegramRoutes(app, { botToken, users, adminTelegramId = '', adminUsername = 'helloskills' }) {
  const isAdminProfile = (profile) => adminTelegramId && String(profile.id) === String(adminTelegramId) &&
    typeof profile.username === 'string' && profile.username.toLowerCase() === adminUsername.toLowerCase()
  app.post('/login', {
    schema: {
      body: {
        type: 'object',
        required: ['initData'],
        properties: { initData: { type: 'string', minLength: 1, maxLength: 12000 } },
      },
    },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (!botToken) return reply.code(503).send({ error: 'telegram_login_unavailable' })

    const profile = verifyInitData(request.body.initData, botToken)
    if (!profile) return reply.code(401).send({ error: 'invalid_telegram_init_data' })

    const isNew = await users.registerIfNew(profile)
    return {
      user: { id: profile.id, firstName: profile.first_name, username: profile.username },
      isNew,
      isAdmin: Boolean(isAdminProfile(profile)),
    }
  })

  app.post('/activity', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (!botToken) return reply.code(503).send({ error: 'telegram_login_unavailable' })
    const initData = request.headers['x-telegram-init-data']
    const profile = typeof initData === 'string' ? verifyInitData(initData, botToken) : null
    if (!profile) return reply.code(401).send({ error: 'invalid_telegram_init_data' })
    users.markActive(profile.id)
    return { ok: true }
  })

  app.get('/users', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (!botToken) return reply.code(503).send({ error: 'telegram_login_unavailable' })
    const initData = request.headers['x-telegram-init-data']
    const profile = typeof initData === 'string' ? verifyInitData(initData, botToken) : null
    if (!profile) return reply.code(401).send({ error: 'invalid_telegram_init_data' })
    if (!isAdminProfile(profile)) {
      return reply.code(403).send({ error: 'admin_access_required' })
    }
    return { users: users.listForAdmin() }
  })
}
