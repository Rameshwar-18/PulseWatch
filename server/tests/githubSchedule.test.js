import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPair, SignJWT } from 'jose'
import { githubSchedule } from '../src/monitoring/githubSchedule.js'

// # Local test keys only. Exercise the same claim checks as the live scheduler.
test('only the designated main workflow can run the production scheduler', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const env = {
    VERCEL_ENV: 'production',
    VERCEL_PROJECT_PRODUCTION_URL: 'pulsewatch-topaz.vercel.app',
  }
  assert.equal(githubSchedule({ ...env, VERCEL_ENV: 'preview' }), null)
  assert.equal(githubSchedule({ ...env, VERCEL_PROJECT_PRODUCTION_URL: 'other.example' }), null)
  const verify = githubSchedule(env, publicKey)
  const claims = {
    repository: 'Rameshwar-18/PulseWatch',
    repository_id: '1501907832',
    repository_owner_id: '168541429',
    ref: 'refs/heads/main',
    workflow_ref: 'Rameshwar-18/PulseWatch/.github/workflows/monitor.yml@refs/heads/main',
    event_name: 'schedule',
    iss: 'https://token.actions.githubusercontent.com',
    aud: 'https://pulsewatch-topaz.vercel.app/api/v1/jobs/tick',
    exp: Math.floor(Date.now() / 1000) + 300,
  }
  async function check(fields) {
    const token = await new SignJWT({ ...claims, ...fields })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuedAt()
      .sign(privateKey)
    return verify('Bearer ' + token)
  }
  assert.equal(await check({}), true)
  assert.equal(await check({ event_name: 'workflow_dispatch' }), true)
  assert.equal(await check({ event_name: 'push' }), true)
  for (const fields of [
    { event_name: 'pull_request' },
    { workflow_ref: 'other' },
    { ref: 'refs/heads/test' },
    { repository_id: '0' },
    { aud: 'other' },
    { exp: 1 },
  ])
    assert.equal(await check(fields), false)
  assert.equal(await verify(''), false)
})
