import { ComponentFixture, TestBed } from '@angular/core/testing'
import { NoopAnimationsModule } from '@angular/platform-browser/animations'
import { Router } from '@angular/router'
import { FeedbackDialogComponent } from './feedback-dialog.component'
import { DatabaseService } from 'src/app/core/services/database.service'

describe('FeedbackDialogComponent', () => {
  let fixture: ComponentFixture<FeedbackDialogComponent>
  let component: FeedbackDialogComponent
  let db: jasmine.SpyObj<DatabaseService>

  beforeEach(async () => {
    db = jasmine.createSpyObj<DatabaseService>('DatabaseService', ['sendFeedback'])
    db.sendFeedback.and.resolveTo(true)
    await TestBed.configureTestingModule({
      imports: [FeedbackDialogComponent, NoopAnimationsModule],
      providers: [
        { provide: DatabaseService, useValue: db },
        { provide: Router, useValue: { url: '/dashboard', events: { subscribe: () => ({ unsubscribe() {} }) } } },
      ],
    }).compileComponents()
    fixture = TestBed.createComponent(FeedbackDialogComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  function submitButton() {
    return fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement
  }

  it('does not send an empty or blank message', async () => {
    expect(submitButton().disabled).toBeTrue()
    component.message.set('   ')
    fixture.detectChanges()
    expect(submitButton().disabled).toBeTrue()
    await component.send()
    expect(db.sendFeedback).not.toHaveBeenCalled()
  })

  it('sends the chosen kind, the trimmed message and where it was written, then thanks the author', async () => {
    const problem = fixture.nativeElement.querySelector('input[value="problem"]') as HTMLInputElement
    problem.click()
    component.message.set('  The board froze when I pasted an image.  ')
    fixture.detectChanges()
    submitButton().click()
    await fixture.whenStable()
    fixture.detectChanges()
    expect(db.sendFeedback).toHaveBeenCalledOnceWith({
      kind: 'problem',
      message: 'The board froze when I pasted an image.',
      page: '/dashboard',
      lang: 'en',
    })
    expect(fixture.nativeElement.textContent).toContain('Thank you!')
    expect(fixture.nativeElement.querySelector('form')).toBeNull()
  })

  it('keeps the message and says so when it could not be sent', async () => {
    db.sendFeedback.and.resolveTo(false)
    component.message.set('An idea')
    await component.send()
    fixture.detectChanges()
    expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull()
    expect(component.message()).toBe('An idea')
    expect(component.sent()).toBeFalse()
  })
})
