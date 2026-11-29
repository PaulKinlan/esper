# ESPER — AI Photo Analysis Workstation

A Blade Runner-inspired interactive photo analysis workstation running on **Cloudflare Workers**, **Workers Static Assets**, and **Cloudflare Workers AI**. Inspect photographs across a 10×10 sector grid (`A-1`–`J-10`), navigate with voice or typed natural-language commands, and iteratively enhance or outpaint cropped regions using Google Gemini with automatic edge AI fallback.

**Live:** [https://esper.kinlan-test.workers.dev](https://esper.kinlan-test.workers.dev)

## Features

- **Interactive 10×10 Sector Grid (`A-1`–`J-10`):** Crisp SVG overlay with click-to-lock and keyboard grid navigation (`Shift+Arrows` + `Enter`).
- **Voice & Natural-Language Command Console:** Issue commands like *"zoom B-4 and enhance"*, *"track left 2"*, *"outpaint"*, *"hard copy"*, or *"reset"* via typed console (with history & quick chips) or the browser Web Speech API.
- **Three-Tier Command Interpretation Pipeline:**
  1. Primary: Google Gemini (`ESPER_INTERPRET_MODEL`, default `gemini-3.5-flash-lite`, selectable up to `gemini-3.8-flash`).
  2. Automatic Edge Fallback: **Cloudflare Workers AI** (`env.AI`, default `@cf/google/gemma-4-26b-a4b-it`, selectable `@cf/meta/llama-3.3-70b-instruct-fp8-fast`).
  3. Deterministic Local Parser Fallback (`parseLocalCommand`): Ensures core workstation commands keep working even offline or without API keys.
- **AI Enhance & Outpaint:** Uses Google Gemini image generation (`ESPER_IMAGE_MODEL`, default `gemini-nano-banana-2.1`, with selector for `gemini-3-pro-image-preview` and `gemini-2.5-flash-image` plus live `/api/models?discover=1` discovery) to resolve zoomed details or expand frame boundaries.
- **Workstation Tools & Accessibility:**
  - Built-in starter photographs plus drag-and-drop, file picker, and clipboard paste upload (up to 12 MB base64 payloads).
  - Zoom Lineage History with Undo/Redo, click-to-jump, and Zoom Strip contact sheet export.
  - Draggable, keyboard-accessible Before/After split comparison slider.
  - Native `<dialog>` modals, `aria-live="polite"` announcements, CRT FX / Reduced Motion toggle, and High Contrast phosphor mode.
- **Stateless HMAC Session Auth:** Optional `ESPER_PASSWORD` protection using SHA-256 + `crypto.subtle.timingSafeEqual` and expiring HMAC-SHA256 `HttpOnly; SameSite=Lax; Secure` cookies (runs in open mode when `ESPER_PASSWORD` is unset).

## Architecture & Cloudflare Bindings

Built with Hono, Vite (`@cloudflare/vite-plugin`), and zero-framework TypeScript. Static client assets are served directly at the edge while `/api/*` requests run in the Worker first.

| Resource | Binding | Configuration | Purpose |
| --- | --- | --- | --- |
| **Workers AI** | `AI` | `ai.binding` | Edge GPU command interpreter (`@cf/google/gemma-4-26b-a4b-it` / Llama 3.3 70B) used directly or as automatic Gemini fallback |
| **Static Assets** | `ASSETS` | `not_found_handling: "single-page-application"`, `run_worker_first: ["/api/*"]` | Serves Vite-built workstation SPA and starter samples |
| **Observability** | — | `observability.logs` | Structured JSON API latency and error logs (never logs secrets or cookies) |

### Project Structure

```text
├── index.html                  # Workstation SPA shell
├── src/
│   ├── client/                 # Main workstation controller, history/lineage, sample scenes, CSS
│   ├── shared/                 # Command grammar & local parser, 10x10 sector math, model catalog
│   └── worker/
│       ├── index.ts            # Hono Worker API entrypoint
│       ├── auth.ts             # Constant-time password check & HMAC-SHA256 session cookies
│       └── gemini.ts           # Gemini enhance/outpaint, model discovery & Workers AI interpreter
└── test/                       # Vitest suites (auth, commands, sectors, worker API)
```

## API Reference

When `ESPER_PASSWORD` is set, all endpoints below `/api/logout` require a valid session cookie obtained via `POST /api/login`.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ ok, service, hasPassword, hasGeminiKey, hasWorkersAi }` |
| `GET` | `/api/auth/status` | Public | Returns `{ authenticated, open, expiresAt }` (also aliased at `/api/auth-status`) |
| `POST` | `/api/login` | Public | Verifies `{ password }` and sets expiring `HttpOnly` session cookie |
| `POST` | `/api/logout` | Public | Clears the session cookie |
| `GET` | `/api/models` | Required | Returns default model IDs and curated catalogs; `?discover=1` probes live Gemini models |
| `POST` | `/api/enhance` | Required | Enhances or outpaints `{ imageData, mimeType?, mode?: "enhance" \| "outpaint", prompt?, model? }` |
| `POST` | `/api/interpret` | Required | Parses `{ transcript, model? }` into structured workstation commands (`zoom_sector`, `pan`, `enhance`, `outpaint`, `hardcopy`, etc.) |

### Examples

```bash
# Check service & binding readiness
curl https://esper.kinlan-test.workers.dev/api/health

# Authenticate and store session cookie
curl -c cookies.txt -X POST https://esper.kinlan-test.workers.dev/api/login \
  -H "Content-Type: application/json" \
  -d '{"password": "your-access-code"}'

# Interpret a voice/text command using Cloudflare Workers AI directly
curl -b cookies.txt -X POST https://esper.kinlan-test.workers.dev/api/interpret \
  -H "Content-Type: application/json" \
  -d '{"transcript": "zoom in on sector B4 and enhance", "model": "@cf/google/gemma-4-26b-a4b-it"}'
```

## Configuration

### Worker Secrets

Set via `npx wrangler secret put <NAME>` (or `.dev.vars` locally):

| Secret | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for enhance/outpaint) | Google Gemini API key for `/api/enhance`, `/api/interpret`, and `/api/models?discover=1` |
| `ESPER_PASSWORD` | Optional | Workstation access code; omit to run in open mode |

### Environment Variables (`wrangler.jsonc` `vars`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `ESPER_IMAGE_MODEL` | `gemini-nano-banana-2.1` | Default Gemini model for image enhancement and outpainting |
| `ESPER_INTERPRET_MODEL` | `gemini-3.5-flash-lite` | Default Gemini model for natural-language command parsing |
| `ESPER_WORKERS_AI_MODEL` | `@cf/google/gemma-4-26b-a4b-it` | Default Workers AI model for edge command interpretation and fallback |

## Local Development, Testing & Deployment

```bash
npm install

# Start Vite + Cloudflare Workers local dev server
npm run dev

# Verification
npm run typecheck    # TypeScript check (tsc --noEmit)
npm test             # Run Vitest unit & Worker route tests
npm run cf-typegen   # Regenerate worker-configuration.d.ts
```

### Deployment

```bash
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put ESPER_PASSWORD   # optional

npm run deploy
```
