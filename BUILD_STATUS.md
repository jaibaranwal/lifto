# LIFTO — Full-Stack Build Status

**Product:** LIFTO — *Every Product Has a Story.*  
**Workspace:** `/Users/jai/PROJECTS/LIFTO` (`@lifto/shared`, `@lifto/backend`, `@lifto/frontend`)  
**Updated:** 2026-12-22

---

## 1. Architecture & Stack Implemented

- **Shared Package (`/Users/jai/PROJECTS/LIFTO/shared`)**
  - Canonical Zod record & DTO schemas (`schemas/index.ts`), role hierarchy (`owner | admin | editor | viewer`), Gregorian calendar validation (`isValidCalendarDate`), timezone-aware dates, integer minor-unit money helpers, deterministic 4-dimension asset health engine (`evaluateAssetHealth`), and shared multi-line invoice text parser (`parseInvoiceText`).
- **Backend Modular Monolith (`/Users/jai/PROJECTS/LIFTO/backend`)**
  - Express + TypeScript (`app.ts`, `server.ts`) with Zod fail-fast environment config (`config/env.ts`), MongoDB retry connector (`config/db.ts`), Helmet security headers, strict CORS (`CLIENT_URL`), cookie-parser, Pino HTTP logging with redaction, and rate limiting on `/api/v1/auth`.
  - **19 Mongoose Collections & Indexes (`models/`)**: `Users`, `Workspaces`, `WorkspaceMemberships` (with V1.0.1 partial unique indexes for multi-invite support), `SubscriptionEntitlements`, `Properties`, `Locations`, `Assets`, `PlannedPurchases`, `Purchases`, `Documents`, `Coverages`, `MaintenancePlans`, `ServiceLogs` (asset & property-level), `TimelineEvents`, `AuditLogs`, `ReminderLogs`, `QRPassports` (schema provisioned for M8), `AIUsageLedger` (atomic idempotent reservations), `OutboxJobs`.
  - **API Modules (`/api/v1/...`)**:
    - `auth` & `users`: Register, Email Verification, Login, Refresh with single-family token rotation & replay revocation, Logout, Forgot/Reset Password, Profile, Password Change, Account Deletion.
    - `workspaces` & `memberships`: Multi-workspace CRUD, Email Invitations, Race-Safe Invite Acceptance, Role Updates, Member Removal, Ownership Transfer.
    - `properties` & `locations`: CRUD, nested locations, 4 starter rooms (`Living Room`, `Kitchen`, `Bedroom`, `Storage`).
    - `assets`, `planned`, `purchases`: Full CRUD, optimistic concurrency (`version` / `If-Match`), Planned-to-Asset conversion, shared invoice unlinking without orphan deletion, and server-side **P0.2 private-asset leakage filtering** across mixed purchases, documents, search, exports, and AI retrieval.
    - `documents`: Multer memory upload, independent magic-byte validation on `file` / `preview` / `thumbnail` (SVG/HTML blocked with `415`), SHA-256 verification (`422`), two-phase `pending-upload` -> storage (`S3R2StorageProvider` or dev-only `LocalDiskStorageProvider`) -> `active` with failure compensation, 5-minute signed download URLs, server SHA-256 re-verification (`verify-integrity`), and extracted-text deletion preserving original bytes.
    - `coverages`, `maintenance-plans`, `service-logs`, `timeline`, `audit`, `reminders`: Property & asset care tracking, reminder derivation + snooze/dismiss/done actions.
    - `assistant` & `invoices/extract`: Real Multer invoice extraction (`AzureDocumentIntelligenceProvider` when configured, or `LocalBackendOcrProvider` using `pdfjs-dist` Y-line reconstruction + `tesseract.js` fallback), plus grounded `OpenAiLlmProvider` endpoint with explicit consent gate, `AIUsageLedger` reservation/release, `<untrusted_document_data>` prompt-injection delimiters, and citation allow-listing.
    - `sync/import/batch`, `export`, & `internal/*`: Idempotent Stage A-to-B migration batching, server ZIP export via `fflate`, timing-safe `X-Internal-Secret` scheduled health/reminder/reconcile endpoints.
- **Frontend SPA (`/Users/jai/PROJECTS/LIFTO/frontend`)**
  - Preserves complete **Local-First Stage A** (Dexie + IndexedDB + ZIP export/restore + client OCR).
  - Extends seamlessly to **Cloud Stage B** via Axios (`withCredentials: true`, in-memory JWT, single-flight refresh lock, cross-tab `BroadcastChannel` sync), `AuthContext`, mode-isolated `WorkspaceContext`, `CloudDataStore` + unified `dataStore`, `/auth` (Login/Register/Verify/Forgot/Reset), `/assistant` (LIFTO AI Assistant UI), `/household` (Invites, Roles, Reminders), and Settings Stage A -> B migration.

---

## 2. Features Intentionally Unactivated / Future Roadmap

- **QR Passports (`M8`)**, **Subscription Checkout / Billing (`M8`)**, and **External GST Issuer Verification / Recalls (`M9`)**: Schemas and interfaces are preserved cleanly; no fake UI buttons or simulated billing/verification flows are exposed.
- **External Cloud Credentials**: Atlas, Cloudflare R2, OpenAI GPT, Resend/SMTP Email, Azure Document Intelligence, and Web Push VAPID are wired in real provider adapters and fail transparently when keys are omitted from `backend/.env` (see `INTEGRATION_STATUS.md`).

---

## 3. How to Configure & Run Full-Stack Locally

1. Copy `.env.example` to `backend/.env` and configure at minimum `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_JOB_SECRET`, and optionally `R2_*`, `OPENAI_API_KEY`, `RESEND_API_KEY`/`SMTP_*`, and `AZURE_DOCUMENT_INTELLIGENCE_*`.
2. Provision MongoDB indexes and install dependencies:
   ```bash
   npm install
   npm --workspace=backend run indexes
   ```
3. Run Backend & Frontend (in separate terminals):
   ```bash
   npm run dev:backend   # Express API on http://localhost:4000
   npm run dev:frontend  # Vite SPA on http://localhost:5173
   ```
4. Run Verification Commands:
   ```bash
   npm run typecheck
   npm run lint
   npm run test:frontend
   npm run test:backend
   npm run build
   ```
