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
| **CI/CD & Hosting Configs** | Templates (`ci.yml`, `render.yaml`) | No | No | No | No `.git` repository initialized on host yet (`NO_GIT_REPO`); Render/Cloudflare deployments pending live account setup. |

> **Production Readiness Notice:** LIFTO is **NOT yet production-deployed or live-connected** because mandatory external cloud credentials (`MongoDB Atlas`, `Cloudflare R2`, `OpenAI GPT API`, and `Resend/SMTP Email`) remain **Awaiting Authorization / Credentials**. Local-First Stage A and local MongoDB integration tests are operational and verified.
