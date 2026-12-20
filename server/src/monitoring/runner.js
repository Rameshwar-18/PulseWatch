import { setTimeout as sleep } from 'node:timers/promises'
import { publicUrl } from './customTarget.js'

// # Keep outbound requests outside MongoDB transactions. A worker error is
// missing evidence, not a failure of the monitored service.
export async function runCheck(job, { store, targets, probe, now }) {
  const startedAt = now()
  let result
  try {
    const target = job.targetId.startsWith('url:')
      ? job.url && publicUrl(job.url) === job.url && { id: job.targetId, url: job.url }
      : targets.get(job.targetId)
    result = target ? await probe(target) : { outcome: 'missed', errorCode: 'BLOCKED' }
  } catch {
    result = { outcome: 'missed', errorCode: 'INTERNAL' }
  }
  return store.finish(job, startedAt, now(), result)
}

// # Only one claim runs at a time. Up to five checks can be waiting on the
// network. When idle, issue one query per poll instead of five empty queries.
export async function runWorker({
  store,
  targets,
  probe,
  signal,
  now = () => new Date(),
  concurrency = 5,
  pollMs = 3000,
  onError = () => console.error('Worker database operation failed. Retrying.'),
}) {
  const active = new Set()
  const wait = () =>
    sleep(pollMs, undefined, { signal }).catch((error) => {
      if (error.name !== 'AbortError') throw error
    })
  try {
    while (!signal.aborted) {
      if (active.size >= concurrency) {
        await Promise.race(active)
        continue
      }
      let job
      try {
        job = await store.claim(now())
      } catch {
        onError()
      }
      if (!job) {
        await wait()
        continue
      }
      const task = runCheck(job, { store, targets, probe, now })
        .catch(onError)
        .finally(() => active.delete(task))
      active.add(task)
    }
  } finally {
    // A controlled shutdown drains outstanding writes before closing the pool.
    await Promise.allSettled(active)
  }
}
