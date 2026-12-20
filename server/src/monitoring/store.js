import { randomUUID } from 'node:crypto'
import { completedCheck } from './schedule.js'
import { recordTransition } from '../modules/incidents/model.js'

const leaseMs = 30000

// # Claim the oldest eligible monitor in one atomic operation. An expired
// lease allows a different worker to take over after a crash.
export function workerStore(database, Monitor, Check, targetIds, Incident, alerts) {
  async function claim(now) {
    return Monitor.findOneAndUpdate(
      {
        enabled: true,
        archivedAt: null,
        // # Reserve the url: prefix for server-validated custom targets.
        $and: [
          {
            $or: [
              { targetId: { $in: targetIds } },
              { targetId: /^url:/, url: { $type: 'string' } },
            ],
          },
        ],
        nextCheckAt: { $type: 'date', $lte: now },
        $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
      },
      { $set: { leaseToken: randomUUID(), leaseUntil: new Date(now.getTime() + leaseMs) } },
      { sort: { nextCheckAt: 1 }, returnDocument: 'after', timestamps: false },
    ).lean()
  }

  // # Store the sample and advance the schedule together. A pause, edit,
  // lost lease or completed retry makes the conditional update match nothing.
  async function finish(job, startedAt, checkedAt, result) {
    const { incident, ...update } = completedCheck(job, startedAt, checkedAt, result)
    return database.transaction(async (session) => {
      const write = await Monitor.updateOne(
        {
          _id: job._id,
          enabled: true,
          archivedAt: null,
          revision: job.revision,
          nextCheckAt: job.nextCheckAt,
          leaseToken: job.leaseToken,
          leaseUntil: { $gt: new Date() },
        },
        { $set: update, $unset: { leaseToken: 1, leaseUntil: 1 } },
        { session, runValidators: true, timestamps: false },
      )
      if (!write.matchedCount) return false
      // # An invalid or duplicate sample must also roll back the incident change.
      const changed = await recordTransition(Incident, job._id, incident, update.lastCheck, session)
      // # Only confirmed openings and observed recoveries create notifications.
      if (changed) await alerts.enqueue(job, changed, incident.type, session)
      await Check.create([{ monitorId: job._id, ...update.lastCheck }], { session })
      return true
    })
  }

  return { claim, finish }
}
