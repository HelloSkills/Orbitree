import { buildApp } from './app.js'

const app = buildApp()
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    app.close().catch((error) => {
      app.log.error(error)
      process.exitCode = 1
    })
  })
}

try {
  await app.listen({ host: '0.0.0.0', port: 3001 })
} catch (error) {
  app.log.error(error)
  await app.close()
  process.exitCode = 1
}
