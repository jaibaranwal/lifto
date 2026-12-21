# LIFTO — Integration & Access Register

**Last Updated:** 2026-12-22  
**Host Inspection:** `backend/.env` is not present; zero Marketplace plugins are currently signed in (`list_plugin_accounts`); GitHub repository `https://github.com/jaibaranwal/lifto` (`PRIVATE`, default branch `main`) is established, baseline pushed (`d9076cd3bd84571f66ba2741f73d3b49027babe8`, `129` files), and GitHub Actions CI is green on commit `57db6e63d23a60063cdf046455ac21f803031b34`.

---

## 1. Status Matrix (Separate Status Dimensions)

| Integration / Infrastructure | Purpose in LIFTO | Implemented | Configured | Connected | Live-Tested | Blocked / Awaiting Authorization |
|---|---|---|---|---|---|---|
| **MongoDB Atlas** | Cloud production database (19 collections, partial/unique/text indexes, workspace isolation) | **Yes** | **No** | **No** *(local test `mongod` verified)* | **No** *(Atlas untested)* | **Awaiting Authorization — Step 1 (Mandatory)** |
| **Cloudflare R2** | Private object storage for original files, previews, thumbnails, 5-min presigned URLs | **Yes** (`S3R2StorageProvider`) | **No** | **No** *(dev local-disk fallback active)* | **No** | **Awaiting Authorization — Step 2 (Mandatory for Cloud)** |
| **OpenAI GPT API** | Grounded LIFTO AI Assistant (`LlmProvider`, citation validation, `AIUsageLedger`) | **Yes** (`OpenAiLlmProvider`) | **No** | **No** | **No** *(503 release verified)* | **Awaiting Authorization — Step 3 (Mandatory for AI)** |
| **Resend / SMTP (Nodemailer)** | Verification email, password reset, household invitations, scheduled reminder email | **Yes** (`NodemailerMailProvider`) | **No** | **No** | **No** *(spy tested)* | **Awaiting Authorization — Step 4 (Mandatory for Email)** |
| **Azure Document Intelligence** | Optional cloud Prebuilt Invoice OCR (`AzureDocumentIntelligenceProvider`) | **Yes** | **No** | **No** *(local OCR active)* | **No** | **Optional — Awaiting Credentials if Desired** |
| **Local OCR (`pdfjs-dist` + `tesseract.js`)** | Stage A browser OCR + Stage B backend fallback OCR (`LocalBackendOcrProvider`) | **Yes** | **Yes** | **Yes** | **Yes** (Multer upload tested) | **No** |
| **Web Push (`VAPID` + `web-push` + `sw.js`)** | Full push lifecycle: VAPID delivery (`WebPushProvider`), subscription endpoints, UI opt-in (`HouseholdPage`), and SW `push`/`notificationclick` handlers | **Yes** | **No** | **No** | **No** | **Optional (`VAPID_*` keys)** |
| **PWA App Shell & Icons** | [manifest.webmanifest](file:///Users/jai/PROJECTS/LIFTO/frontend/public/manifest.webmanifest), `icon-192.png`, `icon-512.png`, [sw.js](file:///Users/jai/PROJECTS/LIFTO/frontend/public/sw.js), production SW registration | **Yes** | **Yes** | N/A | **Build Verified** *(prod preview offline not separately re-run)* | **No** |
| **GitHub Actions CI/CD** | Version control (`https://github.com/jaibaranwal/lifto`, `main`) & CI pipeline ([.github/workflows/ci.yml](file:///Users/jai/PROJECTS/LIFTO/.github/workflows/ci.yml)) | **Yes** | **Yes** (`main`, OAuth `repo` + `workflow`) | **Yes** | **Yes** (Run `50882615333` passed) | **No** *(Hosting deploys remain separate)* |
| **Render / Cloudflare Hosting** | Production hosting config ([render.yaml](file:///Users/jai/PROJECTS/LIFTO/render.yaml), Cloudflare Pages SPA `dist/`) | **Yes (Templates)** | **No** | **No** | **No** | **Awaiting Deployment & Env Secrets** |
| **Sentry Error Tracking** | Production error alerting | **No** | **No** | **No** | **No** | **Optional (Marketplace plugin available)** |

---

## 2. Safeguards Applied in `verify:integrations` ([verifyIntegrations.ts](file:///Users/jai/PROJECTS/LIFTO/backend/src/scripts/verifyIntegrations.ts))

1. **MongoDB Safety:** Connects strictly using `dbName: process.env.MONGODB_VERIFY_DB || 'lifto_staging_verify'` so actual user/production databases are untouched; inserts, queries, and deletes ONLY a temporary document in `_lifto_healthcheck`.
2. **Cloudflare R2 Safety:** Writes, reads back, and deletes ONLY an isolated object under `_lifto_verify/<runUuid>.txt` (`PutObject` -> `HeadObject` -> Presigned GET -> `DeleteObjects`); never lists or deletes user workspace keys (`workspaces/`).
3. **OpenAI Budget Safety:** Sends a minimal JSON ping capped at `maxTokens: 24`.
4. **Email Safety:** Runs `transporter.verify()` TLS authentication check only; sends a test message ONLY when explicitly invoked with `--send-to <authorized-email>`.

---

## 3. One-by-One Authorization Plan

1. **Step 1 (Active Request): MongoDB Atlas** — Required for cloud database persistence, indexes, and multi-restart verification. Marketplace plugin `antigravity-plugins-partners/plugin/mongodb-atlas` is available; application connection still requires placing a `MONGODB_URI` for a dedicated user/staging cluster into gitignored `backend/.env`.
2. **Step 2 (Next): Cloudflare R2** — Required for private cloud invoice/document storage. Marketplace plugin `antigravity-plugins-partners/plugin/cloudflare` is available; backend also requires scoped R2 credentials in `backend/.env`.
3. **Step 3: OpenAI GPT API** — Required for live grounded AI assistant queries (`/assistant`). Requires `OPENAI_API_KEY` from a funded developer API project in `backend/.env`.
4. **Step 4: Resend / SMTP Email** — Required for live verification, password reset, and household invitation emails. Requires `RESEND_API_KEY` (or SMTP credentials) + `EMAIL_FROM` in `backend/.env`.
5. **Step 5 (Optional): Azure Document Intelligence / Web Push VAPID / Sentry / Hosting**.
