import { loadConfig } from './config'
import { createDb } from './db/client'
import { buildApp, dbPinger } from './app'
import { createMailer, createPaymentProvider } from './providers'
import { googleVerifier } from './auth/google'

const config = loadConfig()
const { db, pool } = createDb(config.DATABASE_URL)
const app = buildApp(
  {
    pingDb: dbPinger(db),
    db,
    paymentProvider: createPaymentProvider(config),
    api: {
      db,
      mailer: createMailer(config),
      google: config.GOOGLE_CLIENT_ID ? googleVerifier(config.GOOGLE_CLIENT_ID) : undefined,
      session: { ttlMs: config.SESSION_TTL_DAYS * 86_400_000, secure: config.COOKIE_SECURE },
      appUrl: config.APP_URL,
    },
  },
  { trustProxy: config.TRUST_PROXY, logger: { level: config.LOG_LEVEL, redact: ['req.headers.authorization', 'req.headers.cookie'] } },
)

let shuttingDown = false
async function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  app.log.info({ signal }, 'shutting down')
  const timer = setTimeout(() => {
    app.log.error('forced shutdown after timeout')
    process.exit(1)
  }, 10_000)
  timer.unref()
  try {
    await app.close()
    await pool.end()
    process.exit(0)
  } catch (err) {
    app.log.error({ err }, 'error during shutdown')
    process.exit(1)
  }
}
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

await app.listen({ host: config.HOST, port: config.PORT })
