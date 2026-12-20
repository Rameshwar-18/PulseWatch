import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { customTarget } from '../../monitoring/customTarget.js'
import { z } from 'zod'
import { validate } from '../../middleware/validate.js'
import { monitorChanges, newMonitor } from './lifecycle.js'
import { displayStatus } from '../../monitoring/status.js'
import { analyze, dailyRates, windows } from '../../monitoring/analytics.js'
import { recentIncidents } from '../incidents/history.js'
import { closeIncident } from '../incidents/model.js'

// # Only explicitly editable fields can reach a database write
const settings = {
  name: z.string().trim().min(1, 'Enter a monitor name.').max(80, 'Use 80 characters or fewer.'),
  intervalSec: z.literal([60, 300], { error: 'Choose 1 or 5 minutes.' }),
}
const createBody = z.union([
  z.strictObject({ ...settings, targetId: z.string().min(1).max(64) }),
  z.strictObject({
    name: settings.name,
    intervalSec: z.literal(300).default(300),
    url: z.string().trim().min(1).max(2048),
    kind: z.enum(['website', 'api']).default('website'),
  }),
])
const editBody = z
  .strictObject({ ...settings, enabled: z.boolean() })
  .partial()
  .refine((fields) => Object.keys(fields).length > 0)

function fail(res, status, code, message) {
  return res.status(status).json({ error: { code, message } })
}

export function monitorRouter(Monitor, targets, Check, Incident) {
  const router = Router()
  const catalog = targets.map(({ id, label }) => ({ id, label }))
  const approved = new Set(catalog.map(({ id }) => id))
  const limitCreates = rateLimit({
    windowMs: 60000,
    limit: 12,
    keyGenerator: (req) => String(req.user.id),
    message: {
      error: { code: 'RATE_LIMITED', message: 'Wait a minute before adding more monitors.' },
    },
  })

  // # A user sees only their own active and paused records, without internal fields
  function owned(req) {
    return { ownerId: req.user.id, archivedAt: null }
  }
  function view(monitor) {
    const { id, name, targetId, intervalSec, enabled, revision, createdAt, lastCheck } = monitor
    const status =
      enabled && !monitor.url && !approved.has(targetId) ? 'unknown' : displayStatus(monitor)
    return {
      id,
      ...(monitor.url && { url: monitor.url, kind: monitor.kind }),
      name,
      targetId,
      intervalSec,
      enabled,
      status,
      revision,
      createdAt,
      lastCheck: lastCheck ?? null,
    }
  }

  router.get('/targets', (_req, res) => res.json({ targets: catalog }))
  router.get('/monitors', async (req, res) => {
    const monitors = await Monitor.find(owned(req)).sort({ createdAt: -1, _id: -1 })
    const rates = await dailyRates(Check, monitors)
    res.json({
      monitors: monitors.map((m) => ({ ...view(m), success24h: rates.get(m.id) ?? null })),
    })
  })

  // # The unique index also handles two simultaneous submissions
  router.post('/monitors', limitCreates, validate(createBody), async (req, res) => {
    let fields = req.body
    if (fields.url) {
      const target = await customTarget(fields.url)
      if (!target)
        return fail(
          res,
          400,
          'INVALID_URL',
          'Enter a public HTTPS domain or URL without credentials, a custom port, query or fragment.',
        )
      fields = { ...fields, ...target }
    } else if (!approved.has(fields.targetId)) {
      return fail(res, 400, 'INVALID_TARGET', 'Choose an approved endpoint.')
    }
    try {
      const monitor = await Monitor.create(newMonitor(req.user.id, fields, new Date()))
      res.status(201).json({ monitor: view(monitor) })
    } catch (error) {
      if (error.code !== 11000) throw error
      return fail(res, 409, 'DUPLICATE_TARGET', 'You already monitor this endpoint.')
    }
  })

  // # Look up the owner and ID together. Missing, archived and inaccessible IDs look alike.
  router.param('id', async (req, res, next, id) => {
    if (!/^[0-9a-f]{24}$/i.test(id)) return fail(res, 400, 'INVALID_ID', 'Invalid monitor ID.')
    const monitor = await Monitor.findOne({ ...owned(req), _id: id })
    if (!monitor) return fail(res, 404, 'NOT_FOUND', 'Monitor not found.')
    req.monitor = monitor
    next()
  })

  router.get('/monitors/:id', (req, res) => {
    res.set('ETag', `"${req.monitor.revision}"`).json({ monitor: view(req.monitor) })
  })

  // # The parameter middleware already checked this monitor's owner and archive state.
  router.get('/monitors/:id/checks', async (req, res) => {
    // # Keep the original last-20 endpoint cheap. A range requests analytics
    // over the full window, including observations older than the first page.
    const { range } = req.query
    if (range !== undefined && (typeof range !== 'string' || !Object.hasOwn(windows, range))) {
      return fail(res, 400, 'INVALID_RANGE', 'Choose 1h, 24h or 7d.')
    }
    const now = Date.now()
    const filter = { monitorId: req.monitor.id }
    if (range)
      filter.checkedAt = { $gt: new Date(now - windows[range].duration), $lte: new Date(now) }
    const query = Check.find(filter)
      .sort({ checkedAt: -1 })
      .select('scheduledAt checkedAt outcome httpStatus latencyMs errorCode -_id')
      .lean()
    if (!range) return res.json({ checks: await query.limit(20) })
    const checks = await query
    const analytics = analyze(checks, range, req.monitor.intervalSec, now)
    res.json({
      monitor: view(req.monitor),
      analytics,
      incidents: await recentIncidents(Incident, req.monitor.id, analytics.start, now),
      checks: checks.slice(0, 20),
    })
  })

  // # Match the displayed revision and recheck ownership atomically at write time
  async function save(req, res) {
    const archive = req.method === 'DELETE'
    const current = req.monitor
    const expected = req.get('If-Match')
    const conflict = () =>
      fail(res, 412, 'STALE_MONITOR', 'This monitor changed. Refresh and try again.')
    if (expected !== undefined && expected !== `"${current.revision}"`) return conflict()
    if (!archive && current.url && req.body.intervalSec && req.body.intervalSec !== 300) {
      return fail(res, 400, 'INVALID_INTERVAL', 'Custom monitors run every 5 minutes.')
    }
    if (!archive && req.body.enabled === true && !current.url && !approved.has(current.targetId)) {
      return fail(res, 400, 'INVALID_TARGET', 'This endpoint is no longer available.')
    }
    const changes = monitorChanges(current, archive ? {} : req.body, new Date(), archive)
    const write = (session) =>
      Monitor.findOneAndUpdate(
        { ...owned(req), _id: current.id, revision: current.revision },
        { $set: changes, $inc: { revision: 1 }, $unset: { leaseToken: 1, leaseUntil: 1 } },
        { returnDocument: 'after', runValidators: true, session },
      )
    // # A worker may confirm an outage after we read the monitor. Invalidate
    // its lease and interrupt any open incident together, even on a retry.
    const updated =
      changes.enabled === false
        ? await Incident.db.transaction(async (session) => {
            const saved = await write(session)
            if (saved)
              await closeIncident(
                Incident,
                current.id,
                new Date(),
                session,
                archive ? 'archive' : 'pause',
              )
            return saved
          })
        : await write()
    if (!updated) return conflict()
    if (archive) return res.status(204).end()
    res.json({ monitor: view(updated) })
  }

  router.patch('/monitors/:id', validate(editBody), save)
  router.delete('/monitors/:id', save)
  return router
}
