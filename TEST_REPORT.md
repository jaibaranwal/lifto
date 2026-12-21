# LIFTO — Verification & Test Report

**Test Run Date:** 2026-12-22  
**Note:** Every test result below reflects actual executed commands and observed browser runs against real code, without mocked success for missing external credentials.

---

## 1. Automated Command Checks

| Check | Command | Outcome | Notes |
|---|---|---|---|
| **TypeScript Check** | `npm run typecheck` | **PASS** (0 errors) | Strict checks across `@lifto/shared`, `@lifto/backend`, and `@lifto/frontend`. |
| **ESLint** | `npm run lint` | **PASS** (0 errors, 4 hook dep warnings) | Clean lint across all frontend modules and new Stage B pages. |
| **Production Build** | `npm run build` | **PASS** | Compiled `@lifto/shared` -> `dist/`, `@lifto/backend` -> `dist/`, and `@lifto/frontend` Vite bundle. |
| **Frontend Unit & IndexedDB Suite** | `npm run test:frontend` | **PASS** (3 files, 12/12 tests) | Verified calendar date validation, minor-unit money formatting, 4-state health engine rules, GST invoice parser, `fake-indexeddb` ownership lifecycle, shared invoice unlink-without-delete, ZIP export/restore + SHA-256 verification + zip-slip rejection + private-asset filtering. |
| **Backend Real-MongoDB Suite** | `npm --workspace=backend run test` | **PASS** (1 file, 3/3 integration tests against live `MongoMemoryServer`) | Verified `/api/v1/health`, all 19 Mongoose models + P0.3 partial indexes, register/verify/login/refresh rotation/replay family revocation/password reset, 2 simultaneous pending invitations + acceptance, Multer magic-byte SVG rejection (`415`), PNG upload + SHA-256 `verify-integrity`, P0.2 private-asset & mixed-invoice privacy isolation, property-level maintenance plans & service logs, real Multer PDF OCR extraction, AI credit reservation + honest `503 AI_NOT_CONFIGURED` release, internal job secret check (`401`), and ZIP export (`200`). |

---

## 2. Live Full-Stack Browser QA (`http://localhost:5173` <-> Express `http://localhost:4000` + Test MongoDB)

Verified interactively in headless Chromium via browser QA subagent across desktop (`1280×800`) and mobile (`390×844`):
- **Stage A Local-First**: Dashboard metrics, Light/Dark/System themes, Sample Household fixture, Global Search across extracted OCR text, manual asset persistence across page refresh, mobile zero horizontal overflow (`390×844`, `overflowPixels: 0`), desktop Asset Detail tabs, and `.zip` backup download.
- **Stage B Full-Stack End-to-End Flow**:
  1. `/auth` Backend Health banner reported `"Connected (MongoDB Ready)"` and accurate storage/AI/email config flags.
  2. Registered accounts (`jai.qa@lifto-test.example` -> `jai.qa3@lifto-test.example`), signed out, signed back in with **0 HTTP 404 requests** and **0 console errors**.
  3. Created `"Indiranagar Loft"` property with **4 starter locations** (`Bedroom`, `Kitchen`, `Living Room`, `Storage`).
  4. Uploaded `synthetic-invoice.pdf` (`SHA-256: 38754879...`) through `/assets/new` Multer OCR endpoint (`POST /workspaces/:wid/invoices/extract`); verified all 8 fields auto-extracted cleanly (`LG OLED Television 55`, `CROMA RETAIL PVT LTD`, `INV-2026-8801`, `89990`, `24` months, `2026-12-20`, `LG`, `Electronics & Devices`), verified & saved Purchase + Asset + Warranty + Document.
  5. Verified embedded PDF `<iframe>` preview loaded `HTTP 200 OK` on Overview and Documents tabs with **0 CSP errors** and **0 blocked requests** (minor cosmetic dark box overlap inside scrolled WebKit/Chromium PDF viewer container noted on `/assets/new`).
  6. Added recurring Maintenance Plan on `/maintenance`, verified Household Member table on `/household`, enabled Workspace AI Consent on `/assistant` and confirmed real `503 AI_NOT_CONFIGURED` error handling without faking GPT responses.
  7. Verified MongoDB persistence across Logout -> Login back in, and downloaded Cloud ZIP export (`GET /workspaces/:wid/export` -> `200 OK`).

---

## 3. Untested External Cloud Scenarios (Blocked Pending Credentials)

The following external network handshakes were NOT executed because real provider credentials were unavailable in this environment:
- MongoDB Atlas live cluster connection (`MONGODB_URI`)
- Cloudflare R2 bucket upload, presigned URL redirect download, and `DeleteObjects` (`R2_*`)
- Live OpenAI GPT API completion & token billing settlement (`OPENAI_API_KEY`)
- Live Nodemailer Resend / SMTP inbox delivery (`RESEND_API_KEY` / `SMTP_*`)
- Live Azure Document Intelligence Prebuilt Invoice REST call (`AZURE_DOCUMENT_INTELLIGENCE_*`)
