import { Injectable, InjectionToken, computed, effect, inject, signal } from '@angular/core'
import { DatabaseService } from './database.service'

export const ANALYTICS_CONSENT_KEY = 'polo-analytics-consent'
/** The AEPD asks to renew a cookie consent at most every 24 months. */
export const ANALYTICS_CONSENT_LIFETIME_MS = 730 * 24 * 60 * 60 * 1000

export type AnalyticsConsent = 'granted' | 'denied'

interface StoredConsent {
  consent: AnalyticsConsent
  at: number
}

export type EventProperties = Record<string, string | number | boolean | null>

/** The part of PostHog the app uses. index.html loads it, only on trama.app. */
export interface PostHogClient {
  opt_in_capturing(): void
  opt_out_capturing(): void
  identify(distinctId: string, properties?: Record<string, string>): void
  capture(event: string, properties?: EventProperties): void
  reset(): void
}

/** Read on every call: the snippet's stub becomes the real client once PostHog loads. */
export const POSTHOG = new InjectionToken<() => PostHogClient | null>('PostHog', {
  providedIn: 'root',
  factory: () => () => (window as Window & { posthog?: PostHogClient }).posthog ?? null,
})

/**
 * Whether the author lets PostHog keep a cookie and link their use of Trama to their account.
 * Without an answer, or after a refusal, PostHog keeps counting visits without cookies
 * (cookieless_mode 'on_reject' with opt_out_capturing_by_default, see index.html).
 */
@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private readonly db = inject(DatabaseService)
  private readonly posthog = inject(POSTHOG)
  private readonly consentState = signal<AnalyticsConsent | null>(null)
  readonly consent = this.consentState.asReadonly()
  /** Only signed-in authors are asked: identifying is what the consent is for. */
  readonly askConsent = computed(() => this.consentState() === null && this.db.user() !== null)
  private identified: string | null = null

  constructor() {
    const stored = readConsent()
    if (stored && Date.now() - stored.at < ANALYTICS_CONSENT_LIFETIME_MS) {
      this.consentState.set(stored.consent)
    } else if (stored) {
      // An expired consent no longer counts: back to cookieless until the author answers again.
      forgetConsent()
      if (stored.consent === 'granted') this.posthog()?.opt_out_capturing()
    }

    effect(() => {
      const user = this.db.user()
      if (this.consentState() !== 'granted' || !user || user.id === this.identified) return
      this.identified = user.id
      const plan = user.profile?.plan
      this.posthog()?.identify(user.id, plan ? { plan } : undefined)
    })
  }

  decide(consent: AnalyticsConsent) {
    this.consentState.set(consent)
    try {
      localStorage.setItem(ANALYTICS_CONSENT_KEY, JSON.stringify({ consent, at: Date.now() }))
    } catch {
      // The choice still applies to this visit.
    }
    if (consent === 'granted') {
      this.posthog()?.opt_in_capturing()
    } else {
      this.identified = null
      this.posthog()?.opt_out_capturing()
    }
  }

  /**
   * Something the author did in the app. Only with their consent: without it, the privacy policy
   * says that just visits are counted. Never anything they wrote in a story.
   */
  track(event: string, properties?: EventProperties) {
    if (this.consentState() !== 'granted') return
    this.posthog()?.capture(event, properties)
  }

  /** On sign-out, so the next person on this browser is not counted as this author. */
  reset() {
    if (this.identified === null) return
    this.identified = null
    this.posthog()?.reset()
  }
}

function readConsent(): StoredConsent | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(ANALYTICS_CONSENT_KEY) ?? 'null')
    if (typeof value !== 'object' || value === null) return null
    const { consent, at } = value as Partial<StoredConsent>
    if ((consent !== 'granted' && consent !== 'denied') || typeof at !== 'number') return null
    return { consent, at }
  } catch {
    return null
  }
}

function forgetConsent() {
  try {
    localStorage.removeItem(ANALYTICS_CONSENT_KEY)
  } catch {
    // Nothing stored to forget.
  }
}
