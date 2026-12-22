# LIFTO — Integration & Access Register

**Last Updated:** 2026-12-22  
**Host Inspection:** Local gitignored `backend/.env` (`0600`) configured with generated local JWT/internal secrets, `GOOGLE_CLIENT_ID` (Google Cloud project `LIFTO` / `seraphic-alloy-518504-g3`, Web Client `LIFTO Web App`, origin `http://localhost:5173`), Atlas `MONGODB_URI` (`lifto_dev` / `lifto_staging_verify`), and live Filebase Free S3 credentials (`FILEBASE_ACCESS_KEY`, `FILEBASE_SECRET_KEY`, `FILEBASE_BUCKET`); **MongoDB Atlas** (`M0` Free `lifto-dev`), **Filebase Free (S3)**, and **Google Sign-In (OIDC)** are live-verified; GitHub repository `https://github.com/jaibaranwal/lifto` (`PRIVATE`, default branch `main`) and CI are active.

---

## 1. Status Matrix (Separate Status Dimensions)

| Integration / Infrastructure | Purpose in LIFTO | Implemented | Configured | Connected | Live-Tested | Blocked / Awaiting Authorization |
|---|---|---|---|---|---|---|
| **MongoDB Atlas** | Cloud production database (19 collections, partial/unique/text indexes, workspace isolation) | **Yes** | **Yes** (`M0` Free `lifto-dev` in `AP_SOUTH_1`, `lifto_app` `readWrite` on `lifto_dev` & `lifto_staging_verify`, scoped IP) | **Yes** | **Yes** (`verify:integrations` on `lifto_staging_verify`, 19 indexes on `lifto_dev`, `/api/v1/health` + 2-boot restart persistence verified) | **No** |
| **Cloudflare R2** | Legacy R2 private bucket option | **Yes** (Adapter compatible) | **No** | **No** | **No** | **Skipped — Payment Authorization Required** *(₹0 policy: rejected billing onboarding)* |
| **Filebase Free (S3-Compatible)** | ₹0 private cloud storage (5 GB pooled free tier, no credit card, presigned URLs) + strict app hard stops (`4 GB` / `4 GB/mo` / `80k A` / `800k B`) | **Yes** (`FilebaseStorageProvider`, `StorageUsageTracker`) | **Yes** (`STORAGE_PROVIDER=auto`, `backend/.env`) | **Yes** | **Yes** (`verify:integrations` + live HTTP Multer upload, `403` unsigned block, `200` signed GET, SHA-256 verify, delete & `LocalDisk` fallback tested) | **No** |
| **OpenAI GPT API / Local Ollama** | Grounded LIFTO AI Assistant (`LlmProvider`, citation validation, `AIUsageLedger`, deterministic summary fallback) | **Yes** (`OpenAiLlmProvider`, `OllamaLlmProvider`, `/assistant/summary`) | **No** *(₹0 fallback active)* | **No** | **No** *(503 release + ₹0 summary tested)* | **Optional — OpenAI rejected under ₹0 policy; Ollama optional (`OLLAMA_BASE_URL`)** |
| **Google Sign-In (OIDC / GSI)** | Consumer SaaS Google Sign-In (`openid`, `email`, `profile` only; ID token verification, linking/unlinking, takeover guard) | **Yes** (`OfficialGoogleTokenVerifier`, `GoogleSignInButton`) | **Yes** (`GOOGLE_CLIENT_ID` in `backend/.env` & Render; origins `http://localhost:5173`, `https://lifto-app.onrender.com`) | **Yes** | **Yes** (Live Google OAuth new registration -> `/onboarding`, returning login, and hosted login on `https://lifto-app.onrender.com` verified) | **No** *(External `Testing` mode includes `jaibaranwal1@gmail.com`; add extra emails as test users if needed for demo)* |
| **Resend / SMTP (Nodemailer)** | Verification email, password reset, household invitations, scheduled reminder email | **Yes** (`NodemailerMailProvider`) | **No** | **No** | **No** *(spy tested)* | **Awaiting Authorization — Step 4 (Mandatory for Email)** |
| **Azure Document Intelligence** | Optional cloud Prebuilt Invoice OCR (`AzureDocumentIntelligenceProvider`) | **Yes** | **No** | **No** *(local OCR active)* | **No** | **Optional — Awaiting Credentials if Desired** |
| **Local OCR (`pdfjs-dist` + `tesseract.js`)** | Stage A browser OCR + Stage B backend fallback OCR (`LocalBackendOcrProvider`) | **Yes** | **Yes** | **Yes** | **Yes** (Multer upload tested) | **No** |
| **Web Push (`VAPID` + `web-push` + `sw.js`)** | Full push lifecycle: VAPID delivery (`WebPushProvider`), subscription endpoints, UI opt-in (`HouseholdPage`), and SW `push`/`notificationclick` handlers | **Yes** | **No** | **No** | **No** | **Optional (`VAPID_*` keys)** |
| **PWA App Shell & Icons** | [manifest.webmanifest](file:///Users/jai/PROJECTS/LIFTO/frontend/public/manifest.webmanifest), `icon-192.png`, `icon-512.png`, [sw.js](file:///Users/jai/PROJECTS/LIFTO/frontend/public/sw.js), production SW registration | **Yes** | **Yes** | N/A | **Build Verified** *(prod preview offline not separately re-run)* | **No** |
| **GitHub Actions CI/CD** | Version control (`https://github.com/jaibaranwal/lifto`, `main`) & CI pipeline ([.github/workflows/ci.yml](file:///Users/jai/PROJECTS/LIFTO/.github/workflows/ci.yml)) | **Yes** | **Yes** (`main`, OAuth `repo` + `workflow`) | **Yes** | **Yes** (Run `50882615333` passed) | **No** *(Hosting deploys remain separate)* |
| **Render Hosting (Same-Origin Demo)** | Free-tier presentation hosting serving Express API + React/Vite SPA (`https://lifto-app.onrender.com`) | **Yes** ([render.yaml](file:///Users/jai/PROJECTS/LIFTO/render.yaml), same-origin `app.ts`) | **Yes** (`lifto-app`, **Free `$0/mo`**, Render Oregon CIDRs `74.220.48.0/24` + `74.220.56.0/24` in Atlas) | **Yes** | **Yes** (Google login, reload `/auth/refresh` `200`, browser invoice photo OCR -> save -> `lifto-free.s3.filebase.io` download, and post-restart persistence verified live) | **Demo Only** *(Free tier sleeps on inactivity; unbacked email signup disabled until Brevo/SMTP configured)* |
| **Sentry Error Tracking** | Production error alerting | **No** | **No** | **No** | **No** | **Optional (Marketplace plugin available)** |

---

## 2. Safeguards Applied in `verify:integrations` ([verifyIntegrations.ts](file:///Users/jai/PROJECTS/LIFTO/backend/src/scripts/verifyIntegrations.ts))

1. **MongoDB Safety:** Connects strictly using `dbName: process.env.MONGODB_VERIFY_DB || 'lifto_staging_verify'` so actual user/production databases are untouched; inserts, queries, and deletes ONLY a temporary document in `_lifto_healthcheck`.
2. **Filebase Free S3 Safety:** Writes, checks SHA-256 + `HeadObject`, verifies 60s presigned GET, and deletes ONLY an isolated object under `_lifto_verify/<runUuid>.txt`; never lists or deletes user workspace keys (`workspaces/`). Enforces strict ₹0 app hard stops (`4 GB` storage, `4 GB/mo` download, `80k` Class A, `800k` Class B). **Cloudflare R2 is permanently skipped** under the ₹0 no-card policy.
3. **OpenAI Budget Safety:** Sends a minimal JSON ping capped at `maxTokens: 24`.
4. **Email Safety:** Runs `transporter.verify()` TLS authentication check only; sends a test message ONLY when explicitly invoked with `--send-to <authorized-email>`.

---

## 3. One-by-One Authorization Plan

1. **Step 1 (Completed & Live-Tested): MongoDB Atlas** — Connected via `antigravity-plugins-partners/plugin/mongodb-atlas` (`LIFTO` project `6b29830cd30ed19be0ed937c`, M0 Free cluster `lifto-dev` in `AP_SOUTH_1`, least-privilege `lifto_app` user scoped to `lifto_dev` & `lifto_staging_verify`, scoped IP access list). Verified 19 indexes in `lifto_dev`, `verify:integrations` isolated probe in `lifto_staging_verify`, and multi-restart persistence.
2. **Step 2 (Completed & Live-Tested): Storage (`Filebase Free S3` + `LocalDisk` Fallback)** — **Cloudflare R2** is marked **Skipped — Payment Authorization Required** (rejected under strict ₹0 no-card policy). **Filebase Free** (`https://s3.filebase.io`, 5 GB no-card free tier, private bucket, SigV4 presigned URLs) + strict ₹0 application hard stops (`4 GB` stored, `4 GB/mo` download, `80k/mo` Class A, `800k/mo` Class B) is configured in `backend/.env` and live-verified (`verify:integrations` + HTTP Multer/SHA-256/`403` private block/presigned GET/delete + `LocalDiskStorageProvider` fallback).
3. **Step 3: OpenAI GPT API** — Required for live grounded AI assistant queries (`/assistant`). Requires `OPENAI_API_KEY` from a funded developer API project in `backend/.env`.
4. **Step 4: Resend / SMTP Email** — Required for live verification, password reset, and household invitation emails. Requires `RESEND_API_KEY` (or SMTP credentials) + `EMAIL_FROM` in `backend/.env`.
5. **Step 5 (Optional): Azure Document Intelligence / Web Push VAPID / Sentry / Hosting**.
