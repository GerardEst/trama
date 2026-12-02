import { Component, inject } from '@angular/core'
import { CommonModule } from '@angular/common'
import { RouterOutlet } from '@angular/router'
import { ActiveStoryTitleService } from './shared/services/active-story-title.service'
import { ThemeService } from './shared/services/theme.service'
import { AnalyticsService } from './core/services/analytics.service'
import { AnalyticsConsentComponent } from './shared/components/analytics-consent/analytics-consent.component'

@Component({
  selector: 'polo-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, AnalyticsConsentComponent],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
})
export class AppComponent {
  readonly analytics = inject(AnalyticsService)

  constructor() {
    inject(ActiveStoryTitleService)
    inject(ThemeService)
  }
}
