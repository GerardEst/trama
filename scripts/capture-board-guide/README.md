# Board guide videos

The videos of the guide on the board (`polo-board-guide`), in `src/assets/videos/guide/`, are recordings of the actual editor, one per step (`GUIDES`), language and theme: `start-ca-light.webm`, `start-ca-dark.webm`… All Supabase requests are intercepted and credentials are deliberately invalid: no real account or backend writes are involved.

## Regenerate

Record them again when the look of the board changes. Start the local application, then run (it needs `ffmpeg`):

```bash
npx playwright test --config=scripts/capture-board-guide/playwright.config.ts
```

It overwrites the videos in the repository. Add `-g "text ca"` to record only some of them. Optional variables:

- `TRAMA_CAPTURE_BASE_URL`: local preview URL, by default `http://localhost:4200`.
- `CHROME_BIN`: Chromium executable, if the bundled Playwright browser is unavailable.

Keep the `width` and `height` of the component's `<video>` in step with the size they are written at (640 × 354).
