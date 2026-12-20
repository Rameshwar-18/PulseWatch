import { timingSafeEqual } from 'node:crypto'
import { deliverNext } from '../modules/alerts/delivery.js'
import { createProbe } from './probe.js'
import { runCheck } from './runner.js'
import { workerStore } from './store.js'

// # Finish all work before the function returns. Each lane takes at most two
// jobs, so five lanes can handle ten due monitors without a permanent loop.
export async function runBatch({ store, targets, probe, alerts, now = () => new Date() }) {
  async function lane() {
    let count = 0
    for (let i = 0; i < 2; i++) {
      const job = await store.claim(now())
      if (!job) break
      if (await runCheck(job, { store, targets, probe, now })) count++
    }
    return count
  }
  const results = await Promise.allSettled(Array.from({ length: 5 }, lane))
  // # Drain one queued email after check transactions commit. The normal
  // delivery lease and retry policy also cover overlapping invocations.
  const mailProcessed = await deliverNext(alerts)
  const failure = results.find((result) => result.status === 'rejected')
  if (failure) throw failure.reason
  return { checks: results.reduce((sum, result) => sum + result.value, 0), mailProcessed }
}

export function scheduledChecks(models, config, secret, verifyWorkflow) {
  const { database, Monitor, Check, Incident, alerts } = models
  const targets = new Map(models.targets.map((target) => [target.id, target]))
  const store = workerStore(database, Monitor, Check, [...targets.keys()], Incident, alerts)
  const probe = createProbe(config)
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    // # Standalone schedulers use a separate secret. GitHub uses a short-lived identity.
    const useSecret = secret && secret.trim().length >= 32 && secret !== models.secret
    if (!useSecret && !verifyWorkflow) return res.sendStatus(404)
    if (!req.secure) return res.sendStatus(401)
    const header = req.get('authorization') ?? ''
    const expected = Buffer.from('Bearer ' + (secret || ''))
    const provided = Buffer.from(header)
    const match =
      useSecret && provided.length === expected.length && timingSafeEqual(provided, expected)
    if (!match && !(await verifyWorkflow?.(header))) return res.sendStatus(401)
    res.json(await runBatch({ store, targets, probe, alerts }))
  }
}
