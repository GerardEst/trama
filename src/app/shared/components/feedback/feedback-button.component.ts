import { Component, inject } from '@angular/core'
import { ModalService } from 'src/app/core/services/modal.service'
import { TranslatePipe } from 'src/app/core/i18n/translate.pipe'
import { FeedbackDialogComponent } from './feedback-dialog.component'

/** The way for authors to tell us what they think, at the foot of the dashboard's side menu. */
@Component({
  selector: 'polo-feedback-button',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    <button type="button" class="feedbackButton" (click)="open()" [attr.aria-label]="'dashboard.feedback.open' | t">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" />
        <path d="M8.5 8h7M8.5 11.5h4.5" />
      </svg>
      <span class="feedbackButton__label">{{ 'dashboard.feedback.open' | t }}</span>
    </button>
  `,
  styleUrl: './feedback-button.component.css',
})
export class FeedbackButtonComponent {
  private readonly modal = inject(ModalService)

  open() {
    this.modal.launch(FeedbackDialogComponent)
  }
}
