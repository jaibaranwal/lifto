# LIFTO — Integration & Infrastructure Status

**Updated:** 2026-12-22

| Component | Implemented | Configured | Connected | Live-Tested | Notes & Evidence |
|---|---|---|---|---|---|
| **MongoDB Atlas** | Yes | Yes (`M0` Free `lifto-dev`, `AP_SOUTH_1`) | Yes | **Yes** | 19 indexes provisioned in `lifto_dev`; `verify:integrations` passed inside `lifto_staging_verify`; `/api/v1/health` (`lifto_dev`) and two-boot restart persistence (`lifto_staging_verify`) verified. |
| **Cloudflare R2** | Yes (`S3CompatibleStorageProvider`) | Skipped | No | No | **Skipped — Payment Authorization Required.** Rejected under strict ₹0 no-card/no-billing infrastructure policy. |
| **Filebase Free (S3) & LocalDisk** | Yes (`FilebaseStorageProvider` + `StorageUsageTracker` + `LocalDiskStorageProvider`) | Local: **Yes** / Filebase: Optional | Local: **Yes** / Filebase: No | Local: **Yes** / Filebase: Mock/Integration Tested | No-card 5 GB free tier evaluated (`docs.filebase.com`: private by default, presigned URLs supported, no auto-billing without card). App hard stops (`4 GB` stored, `4 GB/mo` download, `80k/mo` Class A, `800k/mo` Class B) verified cleanly; `LocalDiskStorageProvider` active default fallback. |
| **OpenAI GPT API** | Yes (`OpenAiLlmProvider`) | No | No | No | Grounded retrieval, citation verification, atomic `AIUsageLedger`, and `503` release tested. Awaiting funded `OPENAI_API_KEY`. |
| **Resend / SMTP Email** | Yes (`NodemailerMailProvider`) | No | No | No | Verification/reset/invite flows tested via `TestMailSpy`. Live email delivery awaiting `RESEND_API_KEY` or SMTP credentials. |
| **OCR (Local PDF/Image + Azure Adapter)** | Yes | Local: Yes / Azure: No | Local: Yes / Azure: No | Local: **Yes** / Azure: No | `LocalBackendOcrProvider` (`pdfjs-dist` Y-line + `tesseract.js`) tested via Multer upload. Azure adapter ready if configured. |
| **Web Push (VAPID)** | Yes (`WebPushProvider` + `sw.js` `push` + UI) | No | No | No | Full `web-push` sender, `/push/public-key`, `/users/me/push-subscriptions`, and SW `push`/`notificationclick` listeners implemented; awaiting VAPID keys. |
| **PWA Shell & Icons** | Yes | Yes | N/A | Production bundle verified | `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `sw.js`, and production registration wired. |
| **CI/CD & Hosting Configs** | Yes (`ci.yml`, `render.yaml`) | GitHub CI: Yes / Hosting: No | GitHub: Yes / Hosting: No | GitHub CI: **Yes** / Hosting: No | Private repo `https://github.com/jaibaranwal/lifto` (`main`, baseline `d9076cd3bd84571f66ba2741f73d3b49027babe8`); GitHub Actions run `50882615333` on `57db6e63d23a60063cdf046455ac21f803031b34` & isolated fresh-clone verification passed. Render/Cloudflare deployments remain pending live account setup. |

## GitHub Baseline, Secret Policy & Regular Workflow

- **Repository:** `https://github.com/jaibaranwal/lifto` (`PRIVATE`, default branch `main`)
- **Initial Baseline Commit SHA:** `d9076cd3bd84571f66ba2741f73d3b49027babe8` (`129` tracked files)
- **CI Fix Commit SHA:** `57db6e63d23a60063cdf046455ac21f803031b34` (`fix(ci): build @lifto/shared before running tests and CI checks`)
- **GitHub Actions CI:** Run [`50882615333`](https://github.com/jaibaranwal/lifto/actions/runs/50882615333) succeeded (`npm ci`, `build:shared`, `typecheck`, `lint`, `test:frontend`, `test:backend`, `build`).
- **Secret-Management Policy:** `.env`, `.env.*` (except `.env.example` placeholder templates), `backend/.env`, `frontend/.env`, private keys, local databases, and uploaded documents are excluded by `.gitignore`. Zero real secrets exist in Git history or working tree.
- **Regular Workflow:** Inspect `git status` & branch -> make minimal scoped changes -> run typecheck/lint/tests/build -> inspect diff -> commit logically -> push to `main` (never `git push --force`) -> report SHA & verification.

> **Production Readiness Notice:** LIFTO is **NOT yet production-deployed or fully live-connected** because optional/remaining external cloud services (**Filebase Free** [optional vs ₹0 `LocalDisk` default], **OpenAI GPT API**, and **Resend/SMTP Email**) remain **Awaiting Authorization / Credentials**. **Cloudflare R2** is permanently **Skipped — Payment Authorization Required**. **MongoDB Atlas** (`M0` Free `lifto-dev`), **GitHub CI**, and Local-First Stage A are live-verified.
