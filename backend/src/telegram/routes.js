import { verifyInitData } from './verify-init-data.js'

export async function registerTelegramRoutes(app, { botToken, users }) {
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
    return { user: { id: profile.id, firstName: profile.first_name, username: profile.username }, isNew }
  })
}
