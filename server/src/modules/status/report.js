import { displayStatus } from '../../monitoring/status.js'

const hour = 3600000

// # Classify each hour from completed observations only. Compute the daily
// percentage across individual checks, so sparse hours have the right weight.
export function summarizeHours(rows) {
  const hours = Array(24).fill('unknown')
  let successes = 0
  let total = 0
  for (const { _id, completed, successful } of rows) {
    const index = 23 - _id.age
    hours[index] = successful === completed ? 'up' : successful === 0 ? 'down' : 'mixed'
    successes += successful
    total += completed
  }
  return { hours, success24h: total ? Math.round((10000 * successes) / total) / 100 : null }
}

async function hourlyResults(Check, ids, now) {
  const rows = await Check.aggregate([
    {
      $match: {
        monitorId: { $in: ids },
        checkedAt: { $gt: new Date(now - 24 * hour), $lte: new Date(now) },
        outcome: { $in: ['success', 'failure'] },
      },
    },
    {
      $group: {
        _id: {
          monitor: '$monitorId',
          age: { $floor: { $divide: [{ $subtract: [new Date(now), '$checkedAt'] }, hour] } },
        },
        completed: { $sum: 1 },
        successful: { $sum: { $cond: [{ $eq: ['$outcome', 'success'] }, 1, 0] } },
      },
    },
  ])
  return Map.groupBy(rows, (row) => String(row._id.monitor))
}

// # Recheck ownership and archival on every read. Public labels never fall back
// to private names. Only these explicitly constructed fields cross the API.
export async function statusReport({ Monitor, Check, Incident, targets }, page, now = Date.now()) {
  const monitors = await Monitor.find({
    _id: { $in: page.components.map((c) => c.monitorId) },
    ownerId: page.ownerId,
    archivedAt: null,
  })
    .select(
      'enabled targetId state.status intervalSec lastCheck.checkedAt lastCheck.outcome nextCheckAt',
    )
    .lean()
  const byId = new Map(monitors.map((m) => [String(m._id), m]))
  const selected = page.components.filter((c) => byId.has(String(c.monitorId)))
  if (!selected.length) return null
  const labels = new Map(selected.map((c) => [String(c.monitorId), c.publicLabel]))
  const ids = monitors.map((m) => m._id)
  const approved = new Set(targets.map((t) => t.id))
  const [results, incidents] = await Promise.all([
    hourlyResults(Check, ids, now),
    Incident.find({
      monitorId: { $in: ids },
      startedAt: { $lte: new Date(now) },
      $or: [{ endedAt: null }, { endedAt: { $gt: new Date(now - 7 * 24 * hour) } }],
    })
      .select('monitorId outcome startedAt endedAt')
      .sort({ startedAt: -1, _id: -1 })
      .limit(10)
      .lean(),
  ])
  return {
    title: page.title,
    asOf: now,
    components: selected.map(({ monitorId, publicLabel }) => {
      const id = String(monitorId)
      const monitor = byId.get(id)
      // # Only the identifier is needed here. Custom URLs remain private.
      const known = monitor.targetId.startsWith('url:') || approved.has(monitor.targetId)
      const status = monitor.enabled && !known ? 'unknown' : displayStatus(monitor, now)
      return { publicLabel, status, ...summarizeHours(results.get(id) ?? []) }
    }),
    incidents: incidents.map(({ monitorId, outcome, startedAt, endedAt }) => ({
      publicLabel: labels.get(String(monitorId)),
      outcome,
      startedAt,
      endedAt,
    })),
  }
}
