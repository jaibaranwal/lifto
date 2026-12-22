# LIFTO — Integration & Infrastructure Status

**Updated:** 2026-12-22

| Component | Implemented | Configured | Connected | Live-Tested | Notes & Evidence |
|---|---|---|---|---|---|
| **MongoDB Atlas** | Yes | Yes (`M0` Free `lifto-dev`, `AP_SOUTH_1`) | Yes | **Yes** | 19 indexes provisioned in `lifto_dev`; `verify:integrations` passed inside `lifto_staging_verify`; `/api/v1/health` (`lifto_dev`) and two-boot restart persistence (`lifto_staging_verify`) verified. |
| **Cloudflare R2** | Yes (`S3CompatibleStorageProvider`) | Skipped | No | No | **Skipped — Payment Authorization Required.** Rejected under strict ₹0 no-card/no-billing infrastructure policy. |
| **Filebase Free (S3) & LocalDisk** | Yes (`FilebaseStorageProvider` + `StorageUsageTracker` + `LocalDiskStorageProvider`) | **Yes** (`backend/.env` Filebase + `LocalDisk` fallback) | **Yes** | **Yes** | Live-tested via `verify:integrations` (`_lifto_verify/`) AND HTTP end-to-end (`POST /documents` -> SHA-256 `verify-integrity` -> unsigned `403` block -> signed GET `200` -> delete `204`) plus `STORAGE_PROVIDER=local-disk` fallback. Strict ₹0 hard stops (`4 GB`, `4 GB/mo` download, `80k/mo` Class A, `800k/mo` Class B) active. |
| **AI Assistant (`Ollama` / Deterministic Summary / `OpenAI` Adapter)** | Yes (`OllamaLlmProvider`, `/assistant/summary`, `OpenAiLlmProvider`) | No (₹0 summary active) | No | No | `GET /assistant/summary` works at ₹0 without paid API keys; paid OpenAI billing disabled under ₹0 policy; optional local `OLLAMA_BASE_URL` ready. |
| **Sign in with Google (OIDC)** | Yes (`OfficialGoogleTokenVerifier`, `GoogleSignInButton`, `/auth/google*`) | **Yes** (`http://localhost:5173` + `https://lifto-app.onrender.com`) | **Yes** | **Yes** | Live-tested new Google account registration (`201` -> `/onboarding`), returning Google login (`200`), reload session restore (`200`), and hosted login on `https://lifto-app.onrender.com`. OAuth remains in `Testing` mode (`jaibaranwal1@gmail.com`). |
| **Resend / SMTP Email** | Yes (`NodemailerMailProvider`) | No | No | No | Verification/reset/invite flows tested via `TestMailSpy`. Live email delivery awaiting `RESEND_API_KEY` or SMTP credentials. |
| **OCR (Local PDF/Image + Azure Adapter)** | Yes | Local: Yes / Azure: No | Local: Yes / Azure: No | Local: **Yes** / Azure: No | `LocalBackendOcrProvider` (`pdfjs-dist` Y-line + `tesseract.js`) tested via Multer upload. Azure adapter ready if configured. |
| **Web Push (VAPID)** | Yes (`WebPushProvider` + `sw.js` `push` + UI) | No | No | No | Full `web-push` sender, `/push/public-key`, `/users/me/push-subscriptions`, and SW `push`/`notificationclick` listeners implemented; awaiting VAPID keys. |
| **PWA Shell & Icons** | Yes | Yes | N/A | Production bundle verified | `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `sw.js`, and production registration wired. |
| **CI/CD & Hosting (Render Free Demo)** | Yes (`ci.yml`, `render.yaml`, same-origin `app.ts`) | **Yes** (GitHub CI + Render Free `lifto-app`) | **Yes** | **Yes** | Hosted presentation deployment live at `https://lifto-app.onrender.com` on **Free (`$0/mo`)** plan; verified `/api/v1/health`, Google Sign-In, browser PNG invoice OCR -> Filebase (`s3.filebase.io`) upload/download, Atlas `lifto_dev` persistence across reload and Render container restart (`dk9jg`), and GitHub CI. |

## GitHub Baseline, Secret Policy & Regular Workflow

- **Repository:** `https://github.com/jaibaranwal/lifto` (`PRIVATE`, default branch `main`)
- **Initial Baseline Commit SHA:** `d9076cd3bd84571f66ba2741f73d3b49027babe8` (`129` tracked files)
- **CI Fix Commit SHA:** `57db6e63d23a60063cdf046455ac21f803031b34` (`fix(ci): build @lifto/shared before running tests and CI checks`)
- **GitHub Actions CI:** Run [`50882615333`](https://github.com/jaibaranwal/lifto/actions/runs/50882615333) succeeded (`npm ci`, `build:shared`, `typecheck`, `lint`, `test:frontend`, `test:backend`, `build`).
- **Secret-Management Policy:** `.env`, `.env.*` (except `.env.example` placeholder templates), `backend/.env`, `frontend/.env`, private keys, local databases, and uploaded documents are excluded by `.gitignore`. Zero real secrets exist in Git history or working tree.
- **Regular Workflow:** Inspect `git status` & branch -> make minimal scoped changes -> run typecheck/lint/tests/build -> inspect diff -> commit logically -> push to `main` (never `git push --force`) -> report SHA & verification.

- **Production Auth, Verified Email & Demo Elimination (Verified 2026-12-22):** Public root routes enforce `ProtectedRouteGate` (`/auth` redirect preservation, bootstrap loading spinner, email verification gate, `/onboarding` flow), remove `"Continue in Local-First Mode"` bypass unless `VITE_ENABLE_LOCAL_MODE=true` in dev builds, harden `seed.ts` against non-dev execution, lock down `/api/v1/health` vs `/api/v1/system/capabilities`, and eliminate sample household fixtures (`lifto_dev` audited read-only: 0 documents across 20 collections).

> **Demo Deployment Notice:** LIFTO is deployed as a **₹0 presentation/demo release** at `https://lifto-app.onrender.com` (**Render Free `$0/mo`** same-origin service + **MongoDB Atlas M0 Free** + **Filebase Free S3**). Email/password registration is safely gated in production (`EMAIL_SIGNUP_UNAVAILABLE`) until Brevo/SMTP delivery is configured, keeping Google Sign-In (`Testing` mode for `jaibaranwal1@gmail.com`) as the primary signup path. Not yet a full always-on commercial production launch (Render Free spins down on inactivity; Brevo/Ollama/Web Push/Azure OCR/billing remain deferred).
