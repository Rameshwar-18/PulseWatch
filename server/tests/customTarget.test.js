import assert from 'node:assert/strict'
import test from 'node:test'
import { publicUrl } from '../src/monitoring/customTarget.js'
import { runCheck } from '../src/monitoring/runner.js'

test('only public HTTPS domain names and paths can be stored', () => {
  assert.equal(publicUrl('  Test.Example.com  '), 'https://test.example.com/')
  assert.equal(publicUrl('https://api.example.com:443/health'), 'https://api.example.com/health')
  for (const input of [
    '',
    'localhost',
    'https://app.local',
    'http://example.com',
    'ftp://example.com',
    '127.0.0.1',
    'https://[::1]',
    'https://example.com:8443',
    'https://user@example.com',
    'https://example.com/?token=secret',
    'https://example.com/#private',
    'example.com\\test',
    'https://example.com/a b',
    'https:///example.com',
    'https://foo.internal',
  ])
    assert.equal(publicUrl(input), null, input)
})

test('worker probes stored custom URLs and skips invalid destinations', async () => {
  const results = []
  const probes = []
  const run = (url) =>
    runCheck(
      { targetId: 'url:test', url },
      {
        store: { finish: (_job, _start, _end, r) => results.push(r.outcome) },
        targets: new Map(),
        probe: async (target) => {
          probes.push(target.url)
          return { outcome: 'success' }
        },
        now: () => new Date(),
      },
    )
  await run('https://example.com/health')
  await run('http://localhost/')
  assert.deepEqual(probes, ['https://example.com/health'])
  assert.deepEqual(results, ['success', 'missed'])
})
