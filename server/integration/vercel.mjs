import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import dns from 'node:dns/promises'
import test from 'node:test'
import mongoose from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import request from 'supertest'
import handler from '../index.js'
import { openRuntime } from '../src/runtime.js'

// # This file runs in its own test process. Only the disposable replica, fake
// project hostname and preview inbox are available to the Vercel handler.
test('Vercel cold start, secure session, catalog and protected scheduler', async (t) => {
  const replica = await MongoMemoryReplSet.create({ replSet: { count: 1, ip: '127.0.0.1' } })
  t.after(async () => {
    await mongoose.disconnect()
    await replica.stop()
  })
  Object.assign(process.env, {
    VERCEL_ENV: 'production',
    MONGODB_URI: '',
    SESSION_SECRET: randomUUID(),
    CRON_SECRET: randomUUID(),
    PROBE_TARGETS: '[]',
    VERCEL_PROJECT_PRODUCTION_URL: 'pulsewatch.example',
    MAIL_MODE: 'preview',
  })
  const api = request(handler)
  const ready = '/api/v1/health/ready'
  const tick = '/api/v1/jobs/tick'
  const https = { 'X-Forwarded-Proto': 'https' }
  // # A failed initialization should be retried on the next request.
  await api.get(ready).expect(503)
  process.env.MONGODB_URI = replica.getUri()
  await Promise.all([api.get(ready).expect(200), api.get(ready).expect(200)])
  assert.equal(mongoose.connections.filter((c) => c.readyState === 1).length, 1)
  await api.get('/api/v1/monitors').expect(403)
  await api.get('/api/v1/monitors').set(https).expect(401)
  const signup = await api
    .post('/api/v1/auth/register')
    .set(https)
    .set('X-PulseWatch-Request', '1')
    .send({ name: 'Demo', email: 'demo@example.com', password: randomUUID() })
    .expect(201)
  const session = signup.headers['set-cookie'][0]
  assert.match(session, /; Secure;/)
  const catalog = await api
    .get('/api/v1/targets')
    .set(https)
    .set('Cookie', session.split(';')[0])
    .expect(200)
  assert.deepEqual(
    catalog.body.targets.map((target) => target.id),
    ['pulsewatch-api', 'pulsewatch-ready'],
  )
  assert.doesNotMatch(catalog.text, /pulsewatch\.example/)
  await api.post(tick).set(https).expect(401)
  await api.post(tick).set(https).auth(randomUUID(), { type: 'bearer' }).expect(401)
  await api.post(tick).auth(process.env.CRON_SECRET, { type: 'bearer' }).expect(401)
  await api
    .post(tick)
    .set(https)
    .auth(process.env.CRON_SECRET, { type: 'bearer' })
    .expect('Cache-Control', 'no-store')
    .expect(200, { checks: 0, mailProcessed: false })
  await api.get('/api/v1/missing').expect(404).expect('Content-Type', /json/)

  // # Run custom URL selection and persistence without contacting a real site.
  await t.test('custom URLs reach the worker and analytics once per interval', async (t) => {
    const { workerStore } = await import('../src/monitoring/store.js')
    const { runCheck } = await import('../src/monitoring/runner.js')
    const db = mongoose.connections.find((c) => c.readyState === 1)
    const { Monitor, Check } = db.models
    const store = workerStore(db, Monitor, Check, [], null, null)
    t.mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }])
    const address = 'https://api.example.com/health'
    const cookie = session.split(';')[0]
    const res = await api
      .post('/api/v1/monitors')
      .set(https)
      .set('Cookie', cookie)
      .set('X-PulseWatch-Request', '1')
      .send({ name: 'Custom service', url: address, kind: 'api', intervalSec: 300 })
      .expect(201)
    const job = await store.claim(new Date())
    assert.equal(String(job._id), res.body.monitor.id)
    const saved = await runCheck(job, {
      store,
      targets: new Map(),
      now: () => new Date(),
      probe: async (target) => {
        assert.equal(target.url, address)
        return { outcome: 'success', httpStatus: 200, latencyMs: 75 }
      },
    })
    assert.equal(saved, true)
    assert.equal(await store.claim(new Date()), null)
    const path = '/api/v1/monitors/' + res.body.monitor.id
    const report = await api
      .get(path + '/checks?range=1h')
      .set(https)
      .set('Cookie', cookie)
      .expect(200)
    assert.equal(report.body.analytics.successRate, 100)
    assert.equal(report.body.analytics.buckets.length, 12)
    await api
      .delete(path)
      .set(https)
      .set('Cookie', cookie)
      .set('X-PulseWatch-Request', '1')
      .expect(204)
  })

  // # Only a development catalog permits a loopback probe. Use the same
  // scheduler and database transactions without touching the public internet.
  await t.test('overlapping scheduler calls save one observation per due slot', async (t) => {
    let hits = 0
    const endpoint = http.createServer((_req, res) => {
      hits++
      res.writeHead(200).end()
    })
    t.after(() => endpoint.close())
    endpoint.listen(0, '127.0.0.1')
    await once(endpoint, 'listening')
    const config = {
      NODE_ENV: 'development',
      TRUST_PROXY: '1',
      MONGODB_URI: replica.getUri(),
      SESSION_SECRET: process.env.SESSION_SECRET,
      PORT: endpoint.address().port,
    }
    const { app } = await openRuntime(config, process.env, { scheduled: true })
    const local = request(app)
    const cookie = session.split(';')[0]
    await local
      .post('/api/v1/monitors')
      .set('Cookie', cookie)
      .set('X-PulseWatch-Request', '1')
      .send({ targetId: 'local-api', name: 'Loopback', intervalSec: 60 })
      .expect(201)
    const trigger = () =>
      local.post(tick).set(https).auth(process.env.CRON_SECRET, { type: 'bearer' }).expect(200)
    const results = await Promise.all([trigger(), trigger()])
    assert.equal(hits, 1)
    assert.equal(results[0].body.checks + results[1].body.checks, 1)
    const list = await local.get('/api/v1/monitors').set('Cookie', cookie).expect(200)
    assert.equal(list.body.monitors[0].lastCheck.httpStatus, 200)
  })
})
