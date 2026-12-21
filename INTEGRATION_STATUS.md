# LIFTO — Integration & Infrastructure Status

**Updated:** 2026-12-22

| Component | Implemented | Configured | Connected | Live-Tested | Notes & Evidence |
|---|---|---|---|---|---|
| **MongoDB Atlas** | Yes | No | No *(local `mongod` engine tested)* | No *(Atlas untested)* | Mongoose + all 19 models/indexes verified against `MongoMemoryServer`. Atlas live persistence awaiting `MONGODB_URI` in `backend/.env`. |
| **Cloudflare R2** | Yes (`S3R2StorageProvider`) | No | No | No | `@aws-sdk/client-s3` + presigner implemented. Dev `LocalDiskStorageProvider` tested via Multer/Supertest & browser. Awaiting R2 credentials. |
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

> **Production Readiness Notice:** LIFTO is **NOT yet production-deployed or live-connected** because mandatory external cloud credentials (`MongoDB Atlas`, `Cloudflare R2`, `OpenAI GPT API`, and `Resend/SMTP Email`) remain **Awaiting Authorization / Credentials**. Local-First Stage A and local MongoDB integration tests are operational and verified.
