import { createApp } from './app.js'
import { readTargets } from './config/targets.js'
import { connectDatabase } from './config/database.js'
import { createAccounts } from './modules/auth/accounts.js'
import { createMonitorModel } from './modules/monitors/model.js'
import { createCheckModel } from './modules/monitors/checks.js'
import { createIncidentModel } from './modules/incidents/model.js'
import { createAlerts } from './modules/alerts/model.js'
import { createMailer } from './modules/alerts/mail.js'
import { createStatusPageModel } from './modules/status/model.js'
import { scheduledChecks } from './monitoring/scheduled.js'
import { githubSchedule } from './monitoring/githubSchedule.js'

// # Both the standalone listener and the Vercel function use the same models,
// account store and validation. Only the standalone listener serves React files.
export async function openRuntime(config, env, { clientDir, scheduled = false } = {}) {
  const send = createMailer(env)
  const targets = readTargets(config)
  const { MONGODB_URI, SESSION_SECRET, NODE_ENV, TRUST_PROXY } = config
  const database = MONGODB_URI ? await connectDatabase(MONGODB_URI) : undefined
  try {
    // # The database-free preview exposes service health, but cannot sign users in
    const accounts = database ? await createAccounts(database) : undefined
    const Monitor = database ? await createMonitorModel(database) : undefined
    const Check = database ? await createCheckModel(database) : undefined
    const Incident = database ? await createIncidentModel(database) : undefined
    const models = {
      StatusPage: database ? await createStatusPageModel(database) : undefined,
      alerts: database ? await createAlerts(database, send) : undefined,
      clientDir,
      database,
      accounts,
      Monitor,
      Check,
      Incident,
      targets,
      secret: SESSION_SECRET,
      secure: NODE_ENV === 'production',
      trustProxy: TRUST_PROXY === '1',
    }

    const tick =
      scheduled && database
        ? scheduledChecks(models, config, env.CRON_SECRET, githubSchedule(env))
        : null
    return { app: createApp({ ...models, tick }), database }
  } catch (error) {
    // # Release a partially initialized pool before a later request retries.
    await database?.close()
    throw error
  }
}
