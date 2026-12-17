/**
 * Signed-in pages ask about the analytics cookie, and the question covers part of the board.
 * Tests about other things start from this storage state, with the question answered.
 * tests/dashboard/analytics-consent.test.ts clears it. The board's guide covers part of it too, so it
 * starts closed; tests/dashboard/board-guide.test.ts opens it.
 */
export const appURL = process.env['CI'] ? 'https://trama.app' : 'http://localhost:4200'

export const consentAnswered = {
  cookies: [],
  origins: [{
    origin: appURL,
    localStorage: [
      { name: 'polo-analytics-consent', value: JSON.stringify({ consent: 'denied', at: Date.now() }) },
      { name: 'polo-board-guide', value: 'closed' },
    ],
  }],
}
