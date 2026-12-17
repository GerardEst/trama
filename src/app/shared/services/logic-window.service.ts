import { Injectable, signal } from '@angular/core'

/** Which of the windows that give a story its logic is open on the board, so the guide can explain it. */
@Injectable({ providedIn: 'root' })
export class LogicWindowService {
  readonly open = signal<'events' | 'requirements' | undefined>(undefined)
}
