import express from 'express'
import { readConfig } from './src/config/env.js'
import { openRuntime } from './src/runtime.js'

// # Vercel terminates HTTPS before forwarding to Node. Production settings
// keep cookies secure and exclude all local development probe targets.
async function initialize() {
  const env = process.env
  const local = env.VERCEL_ENV === 'development'
  const config = readConfig({
    ...env,
    NODE_ENV: local ? 'development' : 'production',
    TRUST_PROXY: '1',
  })
  // # Provide a useful initial target without trusting a visitor's Host header.
  const domain = env.VERCEL_PROJECT_PRODUCTION_URL
  if (!local && domain && config.PROBE_TARGETS === '[]') {
    config.PROBE_TARGETS = JSON.stringify([
      {
        id: 'pulsewatch-api',
        label: 'PulseWatch API',
        url: 'https://' + domain + '/api/v1/health',
      },
      {
        id: 'pulsewatch-ready',
        label: 'Database readiness',
        url: 'https://' + domain + '/api/v1/health/ready',
      },
    ])
  }
  return openRuntime(config, env, { scheduled: true })
}

// # Concurrent cold requests share one initialization and one MongoDB pool.
// A failed connection must not permanently poison this warm instance.
let pending
const app = express()
app.disable('x-powered-by')
app.use(async (req, res) => {
  pending ??= initialize().catch((error) => {
    pending = undefined
    console.error('PulseWatch initialization failed.', error.name)
    return null
  })
  const runtime = await pending
  if (!runtime) {
    res.statusCode = 503
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Check server settings and database access.',
        },
      }),
    )
    return
  }
  return runtime.app(req, res)
})

// # Vercel owns the listener. The standalone npm start entry stays in src/index.js.
export default app
