import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import dns from 'node:dns/promises'
import test from 'node:test'
import request from 'supertest'
import { readTargets } from '../src/config/targets.js'
import { monitorChanges } from '../src/modules/monitors/lifecycle.js'
import { fixture } from './support/fixture.js'

const root = '/api/v1/monitors'
const targets = [{ id: 'store', label: 'Store', url: 'https://example.com/private-path' }]
const monitor = { name: 'Shop', targetId: 'store', intervalSec: 60 }

test('custom monitors normalize HTTPS, stay private and keep a five-minute cadence', async (t) => {
  const { account, records } = setup()
  const client = await account()
  const other = await account('Mira')
  const resolve = t.mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }])
  const input = { name: 'Shop API', kind: 'api', url: 'Store.Example.com/health' }
  const { body } = await client.post(root).send(input).expect(201)
  assert.equal(body.monitor.url, 'https://store.example.com/health')
  assert.equal(body.monitor.intervalSec, 300)
  assert.equal(body.monitor.kind, 'api')
  const path = root + '/' + body.monitor.id
  await client
    .post(root)
    .send({ ...input, url: body.monitor.url })
    .expect(409)
  await other.get(path).expect(404)
  await other.get(root).expect(200, { monitors: [] })
  await client.patch(path).send({ url: 'https://other.example.com' }).expect(400)
  await client.patch(path).send({ intervalSec: 60 }).expect(400)
  await client.patch(path).send({ enabled: false }).expect(200)
  await client.patch(path).send({ enabled: true }).expect(200)
  assert.equal(records[0].enabled, true)
  resolve.mock.mockImplementation(async () => [{ address: '10.0.0.1' }, { address: '8.8.8.8' }])
  await client
    .post(root)
    .send({ ...input, url: 'mixed.example.com' })
    .expect(400)
  assert.equal(records.length, 1)
})

// # Match only the filters the router actually sends, including owner and revision
function setup() {
  const records = []
  const matches = (query) => (row) =>
    Object.entries(query).every(([key, value]) => row[key] === value)
  const Monitor = {
    create(fields) {
      const { ownerId, targetId } = fields
      if (records.some(matches({ ownerId, targetId, archivedAt: null }))) {
        throw Object.assign(new Error(), { code: 11000 })
      }
      const id = randomBytes(12).toString('hex')
      const row = { ...fields, id, _id: id, archivedAt: null, revision: 0, createdAt: new Date() }
      records.push(row)
      return row
    },
    find: (query) => ({ sort: () => records.filter(matches(query)).reverse() }),
    findOne: (query) => records.find(matches(query)),
    findOneAndUpdate(query, { $set, $inc }) {
      const row = records.find(matches(query))
      if (!row) return null
      return Object.assign(row, $set, { revision: row.revision + $inc.revision })
    },
  }
  const Incident = {
    db: { transaction: async (run) => run({}) },
    findOneAndUpdate: async () => ({}),
  }
  const { browser, app } = fixture({
    Monitor,
    targets,
    Incident,
    Check: { aggregate: async () => [] },
  })
  async function account(name = 'Alex') {
    const client = browser()
    await client
      .post('/api/v1/auth/register')
      .send({ name, email: name + '@example.com', password: 'test passphrase for monitors' })
      .expect(201)
    return client
  }
  return { account, app, records, Monitor }
}

test('production excludes local endpoints and rejects malformed, duplicate or reserved targets', () => {
  const config = { PROBE_TARGETS: JSON.stringify(targets), NODE_ENV: 'production', PORT: 4123 }
  assert.deepEqual(readTargets(config), targets)
  assert.throws(() => readTargets({ ...config, PROBE_TARGETS: '[]' }), /PROBE_TARGETS/)
  assert.equal(
    readTargets({ ...config, NODE_ENV: 'development' })[0].url,
    'http://127.0.0.1:4123/api/v1/health',
  )
  for (const invalid of [
    'not-json',
    JSON.stringify([...targets, ...targets]),
    JSON.stringify([{ ...targets[0], id: 'local-api' }]),
    JSON.stringify([{ ...targets[0], url: 'http://example.com' }]),
    JSON.stringify([{ ...targets[0], url: 'https://test:secret@example.com/' }]),
  ]) {
    assert.throws(
      () => readTargets({ ...config, PROBE_TARGETS: invalid }),
      (error) => error.message.includes('PROBE_TARGETS') && !error.message.includes('secret'),
    )
  }
})

test('private routes require a session and exclude URLs and ownership from responses', async () => {
  const { app, account } = setup()
  await request(app).get(root).expect(401)
  await request(app).get('/api/v1/targets').expect(401)
  await request(app).post(root).send(monitor).expect(403)
  const a = await account()
  await a
    .get('/api/v1/targets')
    .expect('Cache-Control', 'no-store')
    .expect(200, { targets: [{ id: 'store', label: 'Store' }] })
  const created = await a
    .post(root)
    .send({ ...monitor, name: '  Shop  ' })
    .expect(201)
  assert.equal(created.body.monitor.name, 'Shop')
  assert.equal(created.body.monitor.status, 'pending')
  assert.doesNotMatch(created.text, /private-path|ownerId|nextCheckAt|archivedAt/)
  await a
    .get(root + '/' + created.body.monitor.id)
    .expect('ETag', '"0"')
    .expect(200, created.body)
})

test('a second user cannot list, read, edit, pause or archive the first user’s monitor', async () => {
  const { account, app } = setup()
  const a = await account()
  const b = await account('Lee')
  const created = await a.post(root).send(monitor).expect(201)
  const path = root + '/' + created.body.monitor.id
  await b.get(root).expect(200, { monitors: [] })
  await b.get(path).expect(404)
  await b.get(path + '/checks').expect(404)
  await b.get(path + '/checks?range=24h').expect(404)
  await request(app)
    .get(path + '/checks?range=24h')
    .expect(401)
  for (const range of ['30d', 'toString', '1h&range=7d', '']) {
    await a.get(path + '/checks?range=' + range).expect(400)
  }
  await b.patch(path).send({ name: 'Other' }).expect(404)
  await b.patch(path).send({ enabled: false }).expect(404)
  await b.delete(path).expect(404)
  await b.post(root).send(monitor).expect(201)
  await a.get(root).expect(200, { monitors: [{ ...created.body.monitor, success24h: null }] })
})

test('reject URL overrides, unknown endpoints, invalid fields and changes to the target', async () => {
  const { account } = setup()
  const a = await account()
  for (const invalid of [
    { name: ' ' },
    { name: 'x'.repeat(81) },
    { intervalSec: 2 },
    { intervalSec: '60' },
    { targetId: 'unknown' },
    { url: 'https://example.com/' },
    { ownerId: 'a' },
    { enabled: false },
  ]) {
    await a
      .post(root)
      .send({ ...monitor, ...invalid })
      .expect(400)
  }
  await a.get(root + '/bad-id').expect(400)
  const created = await a.post(root).send(monitor).expect(201)
  const path = root + '/' + created.body.monitor.id
  for (const invalid of [
    {},
    { enabled: 'true' },
    { targetId: 'other' },
    { revision: 90 },
    { intervalSec: 0 },
    { archivedAt: null },
  ]) {
    await a.patch(path).send(invalid).expect(400)
  }
  await a.get(path).expect(200, created.body)
})

test('pausing keeps the target reserved, resuming schedules it, and archiving frees it', async () => {
  const { account, records } = setup()
  const a = await account()
  const created = await a.post(root).send(monitor).expect(201)
  const path = root + '/' + created.body.monitor.id
  const [row] = records
  const due = row.nextCheckAt
  assert.ok(due instanceof Date)
  await a.patch(path).send({ name: 'Production' }).expect(200)
  assert.equal(row.nextCheckAt, due)
  await a.patch(path).send({ enabled: false }).expect(200)
  await a.patch(path).send({ intervalSec: 300 }).expect(200)
  assert.equal(row.intervalSec, 300)
  assert.equal(row.nextCheckAt, null)
  assert.equal(row.state.status, 'paused')
  await a.post(root).send(monitor).expect(409)
  await a.patch(path).send({ enabled: true }).expect(200)
  assert.equal(row.state.status, 'pending')
  assert.ok(row.nextCheckAt instanceof Date)
  await a.delete(path).expect(204)
  assert.equal(row.enabled, false)
  assert.equal(row.nextCheckAt, null)
  assert.ok(row.archivedAt instanceof Date)
  await a.get(root).expect(200, { monitors: [] })
  await a.get(path).expect(404)
  await a.patch(path).send({ enabled: true }).expect(404)
  await a.delete(path).expect(404)
  await a.post(root).send(monitor).expect(201)
})

test('stale UI and simultaneous updates cannot overwrite a newer change', async () => {
  const { account, Monitor, records } = setup()
  const a = await account()
  const created = await a.post(root).send(monitor).expect(201)
  const path = root + '/' + created.body.monitor.id
  await a.patch(path).set('If-Match', '"0"').send({ name: 'Latest' }).expect(200)
  await a.patch(path).set('If-Match', '"0"').send({ name: 'Stale' }).expect(412)
  await a.delete(path).set('If-Match', '"0"').expect(412)
  const write = Monitor.findOneAndUpdate
  Monitor.findOneAndUpdate = (query, changes) => {
    assert.equal(query.ownerId, records[0].ownerId)
    assert.equal(query.archivedAt, null)
    records[0].revision++
    return write(query, changes)
  }
  await a.patch(path).send({ name: 'Overwritten' }).expect(412)
  assert.equal(records[0].name, 'Latest')
})

test('repeated resume leaves an existing result and its schedule intact', () => {
  const current = { enabled: true, state: { status: 'up' }, intervalSec: 60 }
  assert.deepEqual(monitorChanges(current, { enabled: true }, new Date()), { enabled: true })
})
