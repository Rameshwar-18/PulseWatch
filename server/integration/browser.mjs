import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { chromium } from 'playwright'
import { startSite } from './site.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const visible = (page, text) => page.getByText(text, { exact: true }).first().waitFor()

// # Exercise the responsive layout with the real content and loaded fonts.
// Screenshots are opt-in so normal tests never change tracked documentation.
async function layout(page, name, widths = [390, 320, 1280]) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 })
    const overflow = await page.evaluate(async () => {
      await globalThis.document.fonts.ready
      const root = globalThis.document.documentElement
      return root.scrollWidth - root.clientWidth
    })
    if (process.env.PW_SCREENSHOTS === '1' && [390, 1280].includes(width)) {
      await page.screenshot({
        path: 'coverage/review/' + name + '-' + width + '.png',
        fullPage: true,
        animations: 'disabled',
      })
    }
    assert.equal(overflow, 0, name + ' overflows at ' + width + 'px')
  }
}

test('owner and visitor see an outage, recovery and withdrawal', async (t) => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined })
  t.after(() => browser.close())
  const { origin, check } = await startSite(t)
  // # Separate contexts prevent a visitor from inheriting the owner's session.
  const errors = []
  async function openPage() {
    const page = await browser.newPage({ baseURL: origin, locale: 'en-US', timezoneId: 'UTC' })
    page.setDefaultTimeout(8000)
    page.on('pageerror', (error) => errors.push(error.message))
    return page
  }
  const owner = await openPage()
  const visitor = await openPage()
  const password = randomUUID()
  async function credentials() {
    await owner.getByLabel('Email address').fill('demo@example.com')
    await owner.locator('input[name=password]').fill(password)
  }
  await owner.goto('/register')
  await owner.getByLabel('Display name').fill('Alex Taylor')
  await credentials()
  await button(owner, 'Create account').click()
  await visible(owner, 'Available endpoints')
  await button(owner, 'Sign out').click()
  await credentials()
  await button(owner, 'Sign in').click()
  await button(owner, 'Add monitor').click()
  await owner.getByLabel('API', { exact: true }).check()
  await owner.getByLabel('API health URL').fill('http://localhost/health')
  await owner.getByLabel('Monitor name').fill('Blocked URL')
  await button(owner, 'Create monitor').click()
  await owner.getByText(/Enter a public HTTPS domain/).waitFor()
  await button(owner, 'Cancel').click()
  await button(owner, 'Monitor PulseWatch API').click()
  const name = owner.getByLabel('Monitor name')
  await name.fill('   ')
  await name.press('Enter')
  await visible(owner, 'Enter a monitor name.')
  await name.fill('Checkout API')
  await button(owner, 'Create monitor').click()
  await visible(owner, 'Monitor created.')
  await check(200)
  await owner.reload()
  await owner.locator('.monitor-status.up').waitFor()
  await layout(owner, 'dashboard', [320, 390, 768, 820, 1024, 1440, 1280])

  // # Exercise the collapsed menu with a keyboard, including native Escape.
  await owner.setViewportSize({ width: 390, height: 844 })
  const menu = button(owner, 'Open navigation')
  await menu.press('Enter')
  const drawer = owner.getByRole('dialog', { name: 'Workspace navigation' })
  await drawer.waitFor()
  await owner.keyboard.press('Escape')
  await drawer.waitFor({ state: 'hidden' })
  assert.ok(await menu.evaluate((node) => node === node.ownerDocument.activeElement))
  await menu.press('Enter')
  await drawer.getByRole('link', { name: 'Status page' }).click()
  await owner.getByLabel('Page title').fill('Northstar services')
  await owner.getByLabel('Public address').fill('northstar')
  await owner.getByRole('checkbox', { name: 'Checkout API' }).check()
  await owner.getByLabel('Public label for Checkout API').fill('Payments')
  await button(owner, 'Preview').click()
  await visible(owner, 'All services operational')
  await button(owner, 'Back to editor').click()
  await button(owner, 'Save draft').click()
  await visible(owner, 'Draft saved. Only you can see it.')
  await visitor.goto('/status/northstar')
  await visible(visitor, 'Status page unavailable.')
  await button(owner, 'Publish page').click()
  await visible(owner, 'Your status page is live.')
  await layout(owner, 'editor')

  // # A single failure is tentative. The second opens one incident.
  await check(503)
  await visitor.reload()
  await visible(visitor, 'Checking a possible disruption')
  await check(503)
  await button(visitor, 'Refresh public status').click()
  await visible(visitor, 'Service outage detected')
  await visible(visitor, 'Ongoing')
  assert.doesNotMatch(await visitor.locator('body').innerText(), /Checkout API|demo@example.com/)
  await check(200)
  await button(visitor, 'Refresh public status').click()
  await visible(visitor, 'All services operational')
  await visible(visitor, 'Resolved')
  assert.equal(await visitor.locator('.public-event').count(), 1)
  await layout(visitor, 'public')
  await button(owner, 'Unpublish').click()
  await visible(owner, 'Page unpublished. Your edits remain in this form.')
  await button(visitor, 'Refresh public status').click()
  await visible(visitor, 'Status page unavailable.')
  assert.equal(await visitor.getByText('Payments').count(), 0)

  await owner.goto('/notifications')
  await visible(owner, 'Checkout API recovered')
  await visible(owner, 'Checkout API is down')
  await layout(owner, 'notifications')
  await owner.goto('/incidents')
  await owner.locator('.incident-state.resolved').waitFor()
  await layout(owner, 'incidents')
  await owner.getByRole('link', { name: 'Checkout API' }).click()
  await visible(owner, 'Recent checks')
  await layout(owner, 'analytics')

  await owner.goto('/monitors')
  await button(owner, 'Pause Checkout API').click()
  await visible(owner, 'Monitor paused.')
  await owner.getByRole('button', { name: /^Paused 1/ }).click()
  const search = owner.getByRole('searchbox')
  await search.fill('Checkout')
  // # Lose one refresh after filtering. A retry should restore the same view.
  await owner.route('**/api/v1/monitors', (route) => route.abort(), { times: 1 })
  await button(owner, 'Refresh monitors').click()
  await button(owner, 'Try again').click()
  await button(owner, 'Resume Checkout API').waitFor()
  assert.equal(await search.inputValue(), 'Checkout', 'Refresh should keep the search query')
  assert.equal(
    await owner.getByRole('button', { name: /^Paused 1/ }).getAttribute('aria-pressed'),
    'true',
  )
  await layout(owner, 'monitors')
  await button(owner, 'Resume Checkout API').click()
  await visible(owner, 'Monitor resumed.')
  await button(owner, 'Clear filters').click()
  await button(owner, 'Archive Checkout API').click()
  await button(owner, 'Archive monitor').click()
  await visible(owner, 'Monitor archived.')
  assert.deepEqual(errors, [])
})
