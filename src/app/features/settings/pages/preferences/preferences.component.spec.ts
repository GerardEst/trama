import { TestBed } from '@angular/core/testing'
import { PreferencesComponent } from './preferences.component'
import { ThemeService } from 'src/app/shared/services/theme.service'
import { ContextHelpService } from 'src/app/shared/context-help/context-help.service'
import { AnalyticsService } from 'src/app/core/services/analytics.service'

describe('PreferencesComponent', () => {
  it('turns night mode, the contextual help and the usage analytics on and off with labelled switches, and picks the language', async () => {
    await TestBed.configureTestingModule({ imports: [PreferencesComponent] }).compileComponents()
    const theme = TestBed.inject(ThemeService)
    const help = TestBed.inject(ContextHelpService)
    const setDark = spyOn(theme, 'setDark')
    const setHelp = spyOn(help, 'setEnabled')
    const decide = spyOn(TestBed.inject(AnalyticsService), 'decide')
    const fixture = TestBed.createComponent(PreferencesComponent)
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const switches = Array.from(host.querySelectorAll<HTMLButtonElement>('button[role="switch"]'))
    expect(switches.map((item) => item.getAttribute('aria-label'))).toEqual(['Night mode', 'Show contextual help', 'Usage analytics'])
    expect(switches[0].getAttribute('aria-checked')).toBe(String(theme.dark()))
    switches[0].click()
    switches[1].click()
    expect(switches[2].getAttribute('aria-checked')).toBe('false')
    switches[2].click()
    expect(setDark).toHaveBeenCalledOnceWith(!theme.dark())
    expect(setHelp).toHaveBeenCalledOnceWith(!help.enabled())
    expect(decide).toHaveBeenCalledOnceWith('granted')
    expect(host.querySelector('polo-language-selector')).not.toBeNull()
    expect(host.querySelectorAll('.setting__hint').length).toBe(4)
  })
})
