import { Component, computed, inject } from '@angular/core'
import { AnalyticsService } from 'src/app/core/services/analytics.service'
import { I18nService } from 'src/app/core/i18n/i18n.service'
import { TranslatePipe } from 'src/app/core/i18n/translate.pipe'
import { SITE_PAGES, siteUrl } from 'src/app/core/site-links'

/**
 * Asks a signed-in author whether PostHog may keep a cookie and link their use of Trama to
 * their account. Both answers weigh the same, and either one closes it.
 */
@Component({
  selector: 'polo-analytics-consent',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './analytics-consent.component.html',
  styleUrl: './analytics-consent.component.css',
})
export class AnalyticsConsentComponent {
  readonly analytics = inject(AnalyticsService)
  private readonly i18n = inject(I18nService)
  readonly privacyUrl = computed(() => siteUrl(this.i18n.lang(), SITE_PAGES.privacy, 'cookies'))
}
