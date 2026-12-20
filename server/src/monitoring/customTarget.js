import { createHash } from 'node:crypto'
import dns from 'node:dns/promises'
import { isIP } from 'node:net'
import { isPublicAddress, timeoutMs } from './probe.js'

// # The same parser runs before saving and again before each outbound request.
// A plain domain is shorthand for HTTPS. Never store credentials or query tokens.
export function publicUrl(input) {
  if (typeof input !== 'string') return null
  const raw = input.trim()
  if (!raw || raw.length > 2048 || /[\s\\?#@\p{Cc}]/u.test(raw)) return null
  const value = /^https:\/\//i.test(raw) ? raw : 'https://' + raw
  if (!/^https:\/\/[^/]/i.test(value) || !URL.canParse(value)) return null
  const url = new URL(value)
  const host = url.hostname
  const labels = host.split('.')
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.href.length > 2048 ||
    host.length > 253 ||
    isIP(host) ||
    labels.length < 2 ||
    labels.some((s) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) ||
    /\.(localhost|local|internal|home|lan|onion|arpa)$/.test(host)
  )
    return null
  return url.href
}

// # Public DNS at registration is an early check. The probe separately pins a
// validated address to the connection, so a DNS change cannot bypass the check.
export async function customTarget(input) {
  const url = publicUrl(input)
  if (!url) return null
  let timer
  try {
    const answers = await Promise.race([
      dns.lookup(new URL(url).hostname, { all: true }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve([]), timeoutMs)
      }),
    ])
    if (!answers.length || answers.some(({ address }) => !isPublicAddress(address))) return null
    // The existing per-owner unique index also prevents duplicate normalized URLs.
    return { targetId: 'url:' + createHash('sha256').update(url).digest('hex'), url }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
