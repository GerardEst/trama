import { test, expect, type Page } from '@playwright/test'
import { environment } from '../../src/environments/environment'

const authorId = '00000000-0000-4000-8000-000000000021'
const user = {
  id: authorId, email: 'consent-test@example.com', aud: 'authenticated', role: 'authenticated',
  app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2024-01-01T00:00:00Z',
}
const authKey = `sb-${new URL(environment.apiUrl).hostname.split('.')[0]}-auth-token`
const consentKey = 'polo-analytics-consent'

function syntheticSession() {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: authorId, exp: expiresAt, role: 'authenticated' })}.invalid-test-signature`,
    refresh_token: 'test-refresh', token_type: 'bearer',
    expires_at: expiresAt, expires_in: 3600, user,
  }
}

// Invalid synthetic tokens; every Supabase request is intercepted. No real
// account, session or production database is accessed by these tests.
async function signInMocked(page: Page, storedConsent?: object) {
  await page.addInitScript(({ authKey, session, consentKey, storedConsent }) => {
    if (sessionStorage.getItem('consent-test-ready')) return
    sessionStorage.setItem('consent-test-ready', '1')
    localStorage.setItem(authKey, JSON.stringify(session))
    // The project's storage state answers the question for other tests.
    if (storedConsent) localStorage.setItem(consentKey, JSON.stringify(storedConsent))
    else localStorage.removeItem(consentKey)
  }, { authKey, session: syntheticSession(), consentKey, storedConsent })

  await page.route(`${environment.apiUrl}/**`, async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/auth/v1/user') {
      await route.fulfill({ json: user })
    } else if (url.pathname === '/rest/v1/profiles') {
      await route.fulfill({ json: [{ subscription_status: 'active', plan: 'creator', user_name: 'Consent author', next_payment: '2030-01-01' }] })
    } else {
      await route.abort()
    }
  })
}

const banner = (page: Page) => page.getByRole('region', { name: 'Help us improve Trama?' })
const analyticsSwitch = (page: Page) => page.getByRole('switch', { name: 'Usage analytics' })

test('a signed-in author is asked once, and accepting turns the analytics preference on', async ({ page }) => {
  await signInMocked(page)
  await page.goto('/settings/preferences')

  await expect(banner(page)).toBeVisible()
  await expect(analyticsSwitch(page)).toHaveAttribute('aria-checked', 'false')
  await expect(banner(page).getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', /privacy#cookies$/)

  // Accepting and declining weigh the same.
  const accept = banner(page).getByRole('button', { name: 'Accept' })
  const decline = banner(page).getByRole('button', { name: 'Decline' })
  const [acceptBox, declineBox] = [await accept.boundingBox(), await decline.boundingBox()]
  expect(acceptBox?.width).toBe(declineBox?.width)
  expect(acceptBox?.height).toBe(declineBox?.height)

  await accept.click()
  await expect(banner(page)).toHaveCount(0)
  await expect(analyticsSwitch(page)).toHaveAttribute('aria-checked', 'true')
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), consentKey)
  expect(stored.consent).toBe('granted')

  await page.reload()
  await expect(analyticsSwitch(page)).toHaveAttribute('aria-checked', 'true')
  await expect(banner(page)).toHaveCount(0)
})

test('declining keeps the preference off and can be changed later in Preferences', async ({ page }) => {
  await signInMocked(page)
  await page.goto('/settings/preferences')

  await banner(page).getByRole('button', { name: 'Decline' }).click()
  await expect(banner(page)).toHaveCount(0)
  await expect(analyticsSwitch(page)).toHaveAttribute('aria-checked', 'false')

  await analyticsSwitch(page).click()
  await expect(analyticsSwitch(page)).toHaveAttribute('aria-checked', 'true')
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), consentKey)
  expect(stored.consent).toBe('granted')
})

test('the author is asked again once the answer is older than 24 months', async ({ page }) => {
  const twentyFiveMonthsAgo = Date.now() - 761 * 24 * 60 * 60 * 1000
  await signInMocked(page, { consent: 'denied', at: twentyFiveMonthsAgo })
  await page.goto('/settings/preferences')
  await expect(banner(page)).toBeVisible()
})

test('nobody is asked without signing in', async ({ page }) => {
  await page.route(`${environment.apiUrl}/**`, (route) => route.abort())
  await page.goto('/login')
  await expect(page.getByRole('heading').first()).toBeVisible()
  await expect(banner(page)).toHaveCount(0)
})
