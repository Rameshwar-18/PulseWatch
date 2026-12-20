import { createRemoteJWKSet, jwtVerify } from 'jose'

// # Only the deployed PulseWatch project trusts this exact workflow on main.
// Forks, previews and local development never inherit production permissions.
const issuer = 'https://token.actions.githubusercontent.com'
const domain = 'pulsewatch-topaz.vercel.app'
const repository = 'Rameshwar-18/PulseWatch'
const branch = 'refs/heads/main'
const keys = createRemoteJWKSet(new URL('/.well-known/jwks', issuer))

export function githubSchedule(env, keySet = keys) {
  if (env.VERCEL_ENV !== 'production' || env.VERCEL_PROJECT_PRODUCTION_URL !== domain) return null

  return async function authorized(header) {
    if (!header.startsWith('Bearer eyJ') || header.length > 8192) return false
    try {
      const { payload } = await jwtVerify(header.slice(7), keySet, {
        issuer,
        audience: 'https://' + domain + '/api/v1/jobs/tick',
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'iat'],
        maxTokenAge: '5m',
      })
      return (
        payload.repository_id === '1501907832' &&
        payload.repository_owner_id === '168541429' &&
        payload.repository === repository &&
        payload.ref === branch &&
        payload.workflow_ref === repository + '/.github/workflows/monitor.yml@' + branch &&
        ['schedule', 'workflow_dispatch', 'push'].includes(payload.event_name)
      )
    } catch {
      // Never log request tokens or make an unauthorized run on a verification error.
      return false
    }
  }
}
