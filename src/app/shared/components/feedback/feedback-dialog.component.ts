import { Component, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { Router } from '@angular/router'
import { A11yModule } from '@angular/cdk/a11y'
import { ModalWindowComponent } from 'src/app/shared/components/ui/modal-window/modal-window.component'
import { DialogHeaderComponent } from 'src/app/shared/components/dialog-header/dialog-header.component'
import { DatabaseService, FeedbackKind } from 'src/app/core/services/database.service'
import { TranslatePipe } from 'src/app/core/i18n/translate.pipe'
import { I18nService } from 'src/app/core/i18n/i18n.service'
import { TranslationKey } from 'src/app/core/i18n/i18n.types'

export const FEEDBACK_MAX_LENGTH = 4000

/** What the author tells us: an idea, something that went wrong or anything else, in their own words. */
@Component({
  selector: 'polo-feedback-dialog',
  standalone: true,
  imports: [ModalWindowComponent, DialogHeaderComponent, TranslatePipe, FormsModule, A11yModule],
  templateUrl: './feedback-dialog.component.html',
  styleUrl: './feedback-dialog.component.css',
})
export class FeedbackDialogComponent {
  private readonly db = inject(DatabaseService)
  private readonly i18n = inject(I18nService)
  /** The page the dialog was opened from, so a problem can be traced to where it happened. */
  private readonly page = inject(Router).url

  readonly maxLength = FEEDBACK_MAX_LENGTH
  readonly kinds: { value: FeedbackKind, label: TranslationKey }[] = [
    { value: 'idea', label: 'dashboard.feedback.kindIdea' },
    { value: 'problem', label: 'dashboard.feedback.kindProblem' },
    { value: 'other', label: 'dashboard.feedback.kindOther' },
  ]
  readonly kind = signal<FeedbackKind>('idea')
  readonly message = signal('')
  readonly sending = signal(false)
  readonly sent = signal(false)
  readonly failed = signal(false)

  placeholder(): TranslationKey {
    const kind = this.kind()
    return kind === 'idea' ? 'dashboard.feedback.placeholderIdea'
      : kind === 'problem' ? 'dashboard.feedback.placeholderProblem' : 'dashboard.feedback.placeholderOther'
  }

  canSend() {
    return !this.sending() && this.message().trim().length > 0
  }

  async send() {
    if (!this.canSend()) return
    this.sending.set(true)
    this.failed.set(false)
    const sent = await this.db.sendFeedback({
      kind: this.kind(),
      message: this.message().trim().slice(0, FEEDBACK_MAX_LENGTH),
      page: this.page,
      lang: this.i18n.lang(),
    })
    this.sending.set(false)
    if (sent) this.sent.set(true)
    else this.failed.set(true)
  }
}
