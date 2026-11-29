# ESPER — LAPD Photo Analysis Workstation (Cloudflare Workers)

Migrated from Val Town (`paulkinlan/esper`) to Cloudflare Workers with Vite, Hono, Workers Static Assets, and Cloudflare Workers AI fallback.

## Staging URL

- **Workers.dev Staging:** `https://esper.kinlan-test.workers.dev`
- **Legacy Val Town Origin (kept intact until cutover):** `https://esper.val.run/`

## Key Improvements Over Original Val Town Version

- **Modernized AI Models (Late 2026):**
  - Image enhance & outpaint: `gemini-nano-banana-2.1` (with UI selector for `gemini-3-pro-image-preview` / `gemini-2.5-flash-image` and live `/api/models?discover=1` support).
  - Voice & text command interpretation: `gemini-3.5-flash-lite` (with UI selector for `gemini-3.8-flash` and automatic **Cloudflare Workers AI** `@cf/google/gemma-4-26b-a4b-it` / `@cf/meta/llama-3.3-70b-instruct-fp8-fast` edge fallback).
- **Hardened Authentication & Fixed `/api/auth/status`:**
  - Moved `/api/auth/status` (and `/api/auth-status`) above the `/api/*` auth guard so unauthenticated clients receive `200 { authenticated: false }` instead of `401`.
  - Replaced `===` string comparison with SHA-256 + `crypto.subtle.timingSafeEqual`.
  - Switched to expiring HMAC-SHA256 signed `HttpOnly; SameSite=Lax; Secure` session cookies (`POST /api/login`, `POST /api/logout`).
- **Workstation UX & Accessibility (A11Y):**
  - Bundled Vite TypeScript modules + CSS (zero CDN Tailwind, zero external `@import` fonts, zero `esm.town`).
  - Built-in high-detail starter sample photographs (`LEON'S APARTMENT`, `SECTOR 4 OVERPASS`, `TYRELL OCULAR SCAN`), plus drag-and-drop, file picker, and clipboard paste upload.
  - Interactive **Zoom Lineage History** with Undo/Redo, click-to-jump, and **Zoom Strip Contact Sheet** export.
  - Draggable & keyboard-accessible **Before/After Split Comparison** slider.
  - Typed **Command Console** with history & quick chips alongside **Web Speech API** voice control.
  - Crisp **SVG 10×10 Sector Grid (`A-1`–`J-10`)** with click-to-lock and keyboard grid navigation (`Shift+Arrows` + `Enter`).
  - Semantic landmarks, native `<dialog>` modals, `aria-live="polite"` announcements, `:focus-visible`, **CRT FX / Reduced Motion**, and **High Contrast** phosphor toggles.

## Commands

```bash
npm run dev        # Local Vite + Cloudflare Workers dev server
npm run typecheck  # TypeScript check (tsc --noEmit)
npm test           # Run Vitest suite (auth, sectors, commands, worker API)
npm run build      # Build client assets + worker bundle
npm run cf-typegen # Regenerate worker-configuration.d.ts from wrangler.jsonc
npm run deploy     # Build and deploy to Cloudflare Workers
```

## Required Secrets (Wrangler)

Set via `wrangler secret put` or `wrangler secret bulk` (never commit plaintext values):

- `ESPER_PASSWORD` — Access code for authenticating to the ESPER workstation (if unset, workstation runs in open mode).
- `GEMINI_API_KEY` — Google Gemini API key used by `/api/enhance`, `/api/interpret`, and `/api/models?discover=1`.

## `esper.val.run` Cutover Checklist

1. Verify `https://esper.kinlan-test.workers.dev` passes auth, sample loading, command interpretation, and enhance/outpaint checks.
2. Confirm `ESPER_PASSWORD` and `GEMINI_API_KEY` are populated in Cloudflare Worker secrets (`npx wrangler secret list`).
3. If attaching a custom domain on Cloudflare, add `routes` in `wrangler.jsonc` and redeploy (`npm run deploy`).
4. Set a redirect on Val Town (`set_val_redirect` for `paulkinlan/esper`) to point `esper.val.run` to the final Cloudflare URL only after sign-off.
