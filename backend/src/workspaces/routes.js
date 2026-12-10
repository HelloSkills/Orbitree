import { verifyInitData } from '../telegram/verify-init-data.js'

export async function registerWorkspaceRoutes(app, { botToken, workspaces }) {
  app.addHook('preHandler', async (request, reply) => {
    if (!botToken) return reply.code(503).send({ error: 'telegram_login_unavailable' })
    const initData = request.headers['x-telegram-init-data']
    if (typeof initData !== 'string') return reply.code(401).send({ error: 'missing_telegram_init_data' })
    const user = verifyInitData(initData, botToken)
    if (!user) return reply.code(401).send({ error: 'invalid_telegram_init_data' })
    request.workspaceUserId = user.id
  })

  app.get('/', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    return { data: workspaces.get(request.workspaceUserId) }
  })

  app.put('/', {
    schema: {
      body: {
        type: 'object',
        required: ['topics', 'completed', 'savedAt'],
        additionalProperties: false,
        properties: {
          topics: { type: 'array', maxItems: 1000 },
          standaloneNotes: { type: 'array', maxItems: 20000 },
          orbitSlots: { type: 'array', maxItems: 10, items: { type: ['string', 'null'], maxLength: 200 } },
          treePreferences: {
            type: 'object', additionalProperties: false, required: ['pinned', 'order'],
            properties: {
              pinned: { type: 'array', maxItems: 21000, uniqueItems: true, items: { type: 'string' } },
              order: { type: 'object', maxProperties: 1002,
                additionalProperties: { type: 'array', maxItems: 21000, uniqueItems: true, items: { type: 'string' } } },
            },
          },
          completed: { type: 'array', maxItems: 20000, items: { type: 'string' } },
          positions: {
            type: 'object', maxProperties: 21000,
            additionalProperties: {
              type: 'object', required: ['x', 'y'], additionalProperties: false,
              properties: { x: { type: 'number' }, y: { type: 'number' } },
            },
          },
          savedAt: { type: 'number' },
        },
      },
    },
  }, async (request) => {
    workspaces.put(request.workspaceUserId, request.body)
    return { ok: true }
  })
}
