export async function registerStatsRoutes(app, { stats }) {
  app.get('/', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store')
    return stats.getSummary()
  })

  app.post('/active-device', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store')
    return stats.incrementDailyDevices()
  })
}
