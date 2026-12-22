# LIFTO — Final Product Architecture V1.0

**Document Version:** V1.0 (Proposed Frozen Implementation Baseline)  
**Date:** 2026-12-21  
**Tagline:** *Every Product Has a Story.*  
**Category:** Household and Personal Asset Management Platform / Digital Product Ownership Platform  
**Companion Governance Documents:**  
- [LIFTO_COMPETITOR_RESEARCH_AND_UX_APPENDIX.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_COMPETITOR_RESEARCH_AND_UX_APPENDIX.md)  
- [LIFTO_ARCHITECTURE_DECISION_REGISTER.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_ARCHITECTURE_DECISION_REGISTER.md)  
- [LIFTO_FINAL_ARCHITECTURE_AUDIT_REPORT.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_FINAL_ARCHITECTURE_AUDIT_REPORT.md)

---

## 1. Executive Summary

**LIFTO** is a full-lifecycle household and personal asset management platform. It transforms scattered invoices, paper warranties, room locations, repair bills, maintenance plans, and family responsibilities into one structured, verifiable ownership record—starting locally in the browser with zero account friction (**Stage A**) and evolving seamlessly onto a multi-tenant cloud platform (**Stage B**) on a single TypeScript codebase.

**What LIFTO is not:** It is neither a bare receipt scanner, nor a single-purpose warranty countdown app, nor an industrial warehouse/CMMS ERP. LIFTO models the complete real-world chain: **Household (`Workspace`) → `Property` → `Location` → `Purchase` (`LineItems`) → `Asset` → `Coverage` / `MaintenancePlan` / `ServiceLog` → `Timeline` / `ReminderLog` / `QRPassport`**, anchored by immutable original `Document` bytes and an AI assistant grounded strictly in authorised household data.

### Overall System Architecture

```mermaid
flowchart TB
  subgraph Client["React + Vite + TypeScript + Tailwind SPA (Stage A & Stage B)"]
    UI["Pages & Feature Modules (38 Screens)"]
    HOOKS["TanStack Query + React Hook Form + Zod + Shared Health Engine"]
    REPO["Repository Interfaces (Workspace, Property, Asset, Purchase, Document, ...)"]
    OUTBOX["Stage B Offline Read Cache & Pending Mutation Outbox"]
    EXT["Extraction & Media Pipeline (heic2any, pdf.js text, Tesseract.js Worker, Web Crypto SHA-256)"]
    UI --> HOOKS --> REPO
    HOOKS --> EXT
    REPO -.-> OUTBOX
  end

  subgraph StageA["Stage A: Local-First Device Storage"]
    LREPO["Local*Repository (Dexie.js)"]
    IDB_META[("IndexedDB: workspaces, properties, locations, assets, purchases, documents, coverages, plans, logs")]
    IDB_BLOB[("IndexedDB: documentBlobs (originalBlob, previewBlob, thumbnailBlob)")]
    LS[("LocalStorage: theme, preferences, UI state")]
    LREPO --> IDB_META
    LREPO --> IDB_BLOB
  end

  subgraph StageB["Stage B: Cloud Modular Monolith"]
    AREPO["Api*Repository (Axios + In-Memory JWT)"]
    API["Express + TypeScript Modular Monolith (/api/v1)"]
    MONGO[("MongoDB Atlas (Flex / M10+)")]
    R2[("Cloudflare R2 (Private Bucket + Presigned URLs)")]
    SMTP["Nodemailer -> Resend / Amazon SES"]
    OCR["ServerOcrProvider (Azure Prebuilt Invoice / Textract)"]
    LLM["LlmProvider (OpenAI GPT-4o-mini / Gemini / Claude) + AIUsageLedger"]
    PUSH["Web Push (VAPID)"]
    AREPO --> API
    API --> MONGO
    API --> R2
    API --> SMTP
    API --> OCR
    API --> LLM
    API --> PUSH
  end

  REPO -->|"VITE_DATA_MODE=local"| LREPO
  REPO -->|"VITE_DATA_MODE=api"| AREPO
  UI --> LS
```

### Input Source Inventory

| Input Artifact | Version / Date | Availability | Material Incorporated |
| --- | --- | --- | --- |
| [LIFTO — Product Architecture and System Design.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO%20%E2%80%94%20Product%20Architecture%20and%20System%20Design.md) | Revision 2 / 2026-12-20 | Available & read in full (1,836 lines) | Core stack, two-stage repository design, 3-part trust model, non-academic identity rule |
| [LIFTO_ARCHITECTURE_REVISION_3.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_ARCHITECTURE_REVISION_3.md) | Revision 3 / 2026-12-21 | Available & read in full (1,775 lines) | Standardised `clientId`, R2 presigned URLs, HEIC original-byte preservation, PDF embedded-text policy, `YYYY-MM-DD`/minor-unit money, 4-state health baseline |
| [LIFTO_REVISION_3_AUDIT_REPORT.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_REVISION_3_AUDIT_REPORT.md) | Revision 3 Audit / 2026-12-21 | Available & read in full | Traceability baseline, vendor checks, resolved & open questions |
| `LIFTO — Deep Web Research, Competitor Analysis & Architecture Verification Report` | 2026-12-20 | **Inaccessible / not present in workspace** | Contents were **not fabricated**; only findings previously integrated into Revision 2 Section 3 were noted, and all competitors + vendors were re-researched independently on 2026-12-21 |

### Key Architectural Resolutions in V1.0

1. **Canonical `Asset` & Household Hierarchy:** Replaced ambiguous `Product` with `Asset`, embedded inside `Workspace (Household)` -> `Property` -> `Location` with role-based permissions (`owner`, `admin`, `editor`, `viewer`) and private-item visibility.
2. **Purchase, Multi-Coverage & Maintenance Spine:** Added `Purchase` (with `lineItems`), separate `PlannedPurchase` (wishlist isolation), multi-record `Coverage` (manufacturer warranty, extended warranty, return window, insurance), `MaintenancePlan`, and `ServiceLog`.
3. **Resolved All 18 Revision 3.0 Audit Gaps:** Fixed misleading-green health states, added time-advancing health recomputation, added Two-Phase Pending-Record R2 upload compensation & orphan reconciliation, added Day-1 Stage B Nodemailer for `emailVerified` & password reset, enforced real calendar validation (`isValidCalendarDate`) + workspace IANA timezones, separated complete `AuditLogs` from bounded `auditRecent`, added independent preview/thumbnail magic-byte validation, adopted TypeScript end-to-end, selected primary OCR/LLM/hosting/domain defaults, and reconciled M1–M9 milestones.

---

## 2. Product Identity and Vision

- **Product Name:** LIFTO
- **Tagline:** *Every Product Has a Story.*
- **Category:** Household and Personal Asset Management Platform / Digital Product Ownership Platform.
- **Core Questions LIFTO Answers:**
  1. What do I own (versus what do I plan to buy)?
  2. Where is it (which household, property, floor, or room)?
  3. When did I buy it, from whom, and how much did I pay?
  4. Where is the untouched original invoice or warranty card?
  5. Is it under manufacturer warranty, extended coverage, or return window?
  6. When was it last serviced, what has maintenance cost, and what is due next?
  7. What needs attention right now, and which household member is responsible?
  8. What is the complete, auditable, portable history of this asset?

**Brand & Identity Policy:** Zero academic, institutional, course, student, examination, or demo-only terminology may appear anywhere in UI copy, metadata, READMEs, schemas, or seed fixtures.

---

## 3. Market and Competitor Research Summary

Full competitor matrices, pricing tiers, verified vs unverified tags, customer review evidence, and source links live in [LIFTO_COMPETITOR_RESEARCH_AND_UX_APPENDIX.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_COMPETITOR_RESEARCH_AND_UX_APPENDIX.md).

**Key Findings Applied to V1.0:**
- **Correcting `iMaintain.ai` Attribution:** `imaintain.ai` is a consumer-first AI home/property/vehicle/belongings platform (~\$9/mo Essential + Plus/Business, shared household task calendar, AI Copilot, ZIP export)—not industrial CMMS software.
- **Preventing Shutdown Lock-In (Centriq & Encircle Lessons):** Both Centriq and Encircle’s free consumer tier shut down, leaving users scrambling to rescue records. LIFTO’s free offline Stage A and open versioned ZIP backup export guarantee zero platform lock-in.
- **Avoiding Billing & Sync Friction (HomeZada, Sortly, Nest Egg):** LIFTO rejects hidden mobile-cancellation traps, confusing local-vs-cloud product splits, and silent sync overwrites.
- **Market Opportunities:** Most competitors either focus narrowly on receipts/warranties (VaultlyKeep, YPP), business stockrooms (Sortly), or heavy remodel/home-finance binders (HomeZada), and **none** combine immutable SHA-256 original file preservation, multi-asset invoice linking, household roles, maintenance cost tracking, grounded AI Q&A, and India-first invoice/GST support in one cohesive web-first platform.

---

## 4. Target Customers and Personas

**Launch Context:** India-first (`INR`, GSTIN/tax fields, `DD/MM/YYYY` user input normalised to `YYYY-MM-DD`, local electronics/appliance brands, multi-language architecture ready) without hardcoding India into core schemas (multi-currency ISO 4217 and IANA timezones built in).

| Segment / Persona | Core Context & Goals | Primary Pain Points | LIFTO Value & Launch Priority |
| --- | --- | --- | --- |
| **1. Urban Tech & Appliance Owner ("Aarav", Primary Launch Customer)** | 26–38 yrs; buys laptops, phones, ACs, purifiers, cameras across e-commerce & retail | Invoices buried in Gmail/WhatsApp; misses 7–14 day return windows; loses paper warranty cards | **P0 Launch Core:** 1-tap invoice capture, instant warranty/return countdowns, search inside invoices |
| **2. Shared Household / Family ("Priya & Rohan", Primary Household Expansion)** | Dual-income household sharing appliances, furniture, kids’ gear, and vehicles | One spouse holds the invoice while the other calls the technician; unclear who handles servicing | **M4–M6 Household Core:** Shared `Workspace`, role permissions, private personal items, assigned maintenance tasks |
| **3. First-Time Homeowner / Renter ("Meera")** | Furnishing a flat or managing landlord-supplied vs self-owned items across rooms | Needs to separate owned items from planned purchases and keep relocation/insurance records | **M2–M5:** `Property` + `Location` rooms, `PlannedPurchase` wishlist isolation, insurance ZIP/PDF export |
| **4. Multi-Property & Vehicle Owner ("Vikram")** | Owns primary home + second/rental property + 2 cars/two-wheelers | Needs to filter assets, service costs, and overdue tasks by property and track vehicle service logs | **M5–M6:** Multi-property switcher, `MaintenancePlan` + `ServiceLog` cost rollups |
| **5. Collector / High-Value Owner ("Kabir")** | Owns cameras, lenses, audio gear, watches, or collectibles | Wants serial numbers, condition photos, valuations, and private resale provenance | **M8:** Condition photo history, insurance valuation report, allow-listed `QRPassport` |

---

## 5. Problems and Jobs-to-Be-Done

| Job-to-Be-Done (JTBD) | Real-World Failure Today | LIFTO Solution |
| --- | --- | --- |
| **"When I buy something important, capture proof without typing everything manually."** | Users snap photos that sit unsorted in camera rolls or delete emails | Separate camera/upload inputs, SHA-256 original preservation, OCR/PDF extraction + mandatory quick verification |
| **"When an item breaks or needs return, tell me immediately if I am covered."** | Users miss short return windows or spend hours hunting PDFs for warranty terms | Multi-coverage tracking (`return-window`, `manufacturer-warranty`, `extended-warranty`), deterministic health badges & reminders |
| **"Keep my home running without one person carrying all mental load."** | HVAC/RO/geyser servicing forgotten until breakdown | Recurring `MaintenancePlan`s, member task assignment, `ServiceLog` cost & technician history |
| **"Prove ownership for insurance, tax, or resale without exposing private finances."** | Forwarding raw invoices leaks home address, price, and PII | Insurance inventory exports; allow-listed `QRPassport` sharing that hides raw invoices & prices by default |
| **"Never lose my records if I switch devices or a service shuts down."** | Vendor shutdowns (Centriq/Encircle) or browser wipes destroy years of logs | Stage A offline + versioned SHA-256-verified ZIP export/import available to every tier forever |

---

## 6. Product Positioning and Differentiation

- **Positioning Statement:** For individuals and households who want complete clarity over what they own, **LIFTO** is a local-first-to-cloud Digital Product Ownership Platform that connects purchases, original invoices, warranties, locations, maintenance, and grounded AI assistance in one verifiable timeline—without locking records behind proprietary silos.
- **Four Core Pillars:**
  1. **Invoice-to-Asset Lineage:** Purchases, line items, and original documents link cleanly to `0..N` owned assets.
  2. **Three-Part Verifiable Trust:** Strictly separates *File Integrity* (SHA-256), *User Verification* (`verified`), and *Issuer Authenticity* (`authenticity`).
  3. **Calm, Household-Ready Hierarchy:** Supports personal items, multi-member households, multiple properties, and rooms without enterprise ERP clutter.
  4. **Zero Lock-In Portability:** Works without an account in Stage A and exports open, hash-verified ZIP archives at every tier.

---

## 7. Complete Feature Catalogue

Milestones: **M1** (Foundation & Local Household P0) · **M2** (Capture & Local Extraction P0) · **M3** (Backup, Polish & M1 Gate) · **M4** (Cloud Accounts, R2 & Migration) · **M5** (Household Collaboration & Multi-Property) · **M6** (Lifecycle, Maintenance & Notifications) · **M7** (AI Assistant & Cloud Document Intelligence) · **M8** (Exports, Insurance & QR Passports) · **M9** (Recalls & Advanced Expansions).

| ID | Feature | Milestone | Stage |
| --- | --- | --- | --- |
| F-01 | Local Workspace, default Property & Locations (Rooms/Spaces), light/dark/system themes | M1 | A |
| F-02 | `Asset` CRUD, 4:3 visual grid, filters (category, property, location, health, warranty, lifecycle state) | M1 | A |
| F-03 | `PlannedPurchase` wishlist (isolated from owned asset counts/totals) + 1-click "Mark Purchased -> Asset" | M1 | A |
| F-04 | `Purchase` (seller, GSTIN, invoice #, subtotal/tax/total minor units) + `Coverage` records | M1 | A |
| F-05 | Separate Camera (`capture="environment"`) & File/PDF picker, SHA-256 on raw bytes, `heic2any` derivatives | M2 | A |
| F-06 | `pdf.js` embedded text -> parser; Tesseract.js Worker OCR (single image); multi-line-item picker; manual fallback | M2 | A |
| F-07 | Mandatory Verification Screen (`InvoiceDraft` confidence/source, edit/clear, `Confirm and save`) | M2 | A |
| F-08 | Deterministic 4-dimension Health Engine (`warranty`, `service`, `integrity`, `attention`) with completeness gate | M1–M2 | A |
| F-09 | Versioned ZIP Export/Import (`manifest.json` v4, zip-slip guard, SHA-256 verification), quota & Safari ITP warnings | M3 | A |
| F-10 | Documents Library (`/app/documents`), search across `Asset` + `Document.extraction.rawText`, `rawText` deletion | M2–M3 | A |
| F-11 | Auth (register, login, rotating refresh cookie, email verification, password reset via Nodemailer, account delete) | M4 | B |
| F-12 | Private R2 Storage (`POST /documents`, Two-Phase compensation, presigned GET URLs, `422 HASH_MISMATCH`) | M4 | B |
| F-13 | Resumable Stage A -> Stage B migration (`POST /sync/import/batch` + `POST /documents`) + optional offline read cache/outbox | M4 | B |
| F-14 | Multi-member `WorkspaceMembership` (`owner/admin/editor/viewer`), invitations, ownership transfer, private assets | M5 | B |
| F-15 | Multi-Property management, nested `Location` hierarchy, asset move history (`locationHistory`) | M5 | A (basic) / B |
| F-16 | `MaintenancePlan` (recurring/one-time), `ServiceLog` (costs, receipts), member assignment, `TimelineEvent` & `AuditLogs` | M6 | B |
| F-17 | Document `verify-integrity` UI + daily timezone-aware health recomputation + in-app/email/Web-Push reminders | M6 | B |
| F-18 | Server OCR (`Azure Document Intelligence` / `Textract`) + AI Assistant (`LlmProvider` GPT primary) + `AIUsageLedger` | M7 | B |
| F-19 | Insurance PDF/CSV claim exports, household ZIP export, `QRPassport` revocable sharing, billing entitlements | M8 | B |
| F-20 | Verified government product recall checks, issuer e-invoice authenticity (GST IRN/QR), resale transfer handoff | M9 | B |

---

## 8. Product Scope and Lifecycle

### Asset Lifecycle State Machine

```text
  PlannedPurchase (wishlist)
         │
         ▼ (converted on purchase)
      [owned] ◄────────────────────┐
       │ │ │                       │
       │ │ └──► [in-maintenance] ──┤ (maintenance complete)
       │ └────► [in-repair] ───────┘ (repair resolved)
       │
       ├──► [returned]   (within return window; coverage closed, invoice & refund log retained)
       ├──► [replaced]   (warranty replacement; links replacedByAssetId, old asset archived)
       ├──► [transferred](handed to another member/external recipient; retains audit trail)
       ├──► [sold]       (resale date/price recorded; optional QR passport revoked or transferred)
       └──► [disposed]   (recycled/discarded; excluded from active owned counts, preserved in audit/spend)
```

**Retention Rules:** Terminal states (`returned`, `replaced`, `transferred`, `sold`, `disposed`) remain searchable under `"Archived / Past Assets"`, retain historical `Purchase`, `ServiceLog`, and `Document` records for tax/warranty/audit accuracy, and stop generating active maintenance or warranty alerts.

---

## 9. Household / Workspace / Property / Location Model

### Relationship Diagram

```mermaid
erDiagram
  USER ||--o{ WORKSPACE_MEMBERSHIP : joins
  WORKSPACE ||--o{ WORKSPACE_MEMBERSHIP : has_members
  WORKSPACE ||--o{ PROPERTY : owns
  PROPERTY ||--o{ LOCATION : contains
  LOCATION ||--o{ LOCATION : parent_of
  WORKSPACE ||--o{ ASSET : scopes
  PROPERTY ||--o{ ASSET : houses
  LOCATION ||--o{ ASSET : places
  USER ||--o{ ASSET : custodian_of
```

### Membership Roles & Permission Matrix

| Capability | Owner | Admin | Editor | Viewer |
| --- | --- | --- | --- | --- |
| View shared workspace assets, properties, documents, plans | Yes | Yes | Yes | Yes |
| View another member's **private** asset (`visibility: 'private'`) | **No** (privacy preserved; owner only sees aggregate storage count) | **No** | **No** | **No** |
| Create/edit/move assets, purchases, documents, service logs | Yes | Yes | Yes | No |
| Soft-delete or permanently purge shared documents/assets | Yes | Yes | Own/custodian only | No |
| Manage Properties, Locations & Workspace Settings | Yes | Yes | No | No |
| Invite/remove members & change roles (except Owner) | Yes | Yes | No | No |
| Manage Billing/Subscription & AI Budget | Yes | No (read-only) | No | No |
| Transfer Ownership / Delete Workspace | Yes | No | No | No |

### Member Lifecycle, Invitations & Private Assets

- **Invitations:** Owner/Admin sends email invite -> creates `WorkspaceMembership` (`status: 'invited'`, SHA-256-hashed 7-day token). Recipient accepts via authenticated account; email must match invite or explicit authenticated acceptance.
- **Private Assets (`Asset.visibility = 'private'`):** Owned by `createdByUserId` / `custodianUserId`. Hidden from all other household members (including Admins and Owners) in queries, search, AI assistant, and reminders, while still counting toward workspace storage quota.
- **Member Removal / Departure:** When a member is removed or leaves:
  1. Shared assets where they were `custodianUserId` clear `custodianUserId` (unassigned) and remain in the workspace.
  2. Their **private** assets must be either exported as a personal ZIP and deleted, moved to their personal workspace, or explicitly reassigned to `'workspace'` visibility by the departing member prior to removal (if forcibly removed by Owner without prior action, private assets enter a 14-day exportable personal quarantine accessible only to that member before purge—never exposed to the household!).
- **Ownership Transfer & Workspace Deletion:** Owner can transfer `'owner'` role to an active `'admin'` after password re-authentication. Workspace deletion requires Owner password + typed confirmation and cascades soft-delete -> R2 purge across all workspace entities.
- **Movable & Unassigned Assets:** `propertyId` and `locationId` are nullable so portable items (laptops, headphones, cameras) can live at workspace level or move between properties/locations, appending an entry to `Asset.locationHistory`.

---

## 10. UX Design Principles and Visual System

**Design Philosophy:** Calm, document-like, and ledger-precise. Trust is built through legibility, whitespace, deterministic statuses, and transparent failure recovery.

### Theme & Design Tokens

- **Theme Modes:** `light` (default), `dark`, and `system` (`prefers-color-scheme`), persisted in `LocalStorage` (`lifto.theme`) and synced to `User.preferences.theme` in Stage B. Applied via Tailwind `darkMode: 'class'` on `<html>` prior to first paint to prevent theme flash.

| Token | Light Mode | Dark Mode | Usage |
| --- | --- | --- | --- |
| `bg.canvas` | `#F7F8FA` | `#0B0F17` | Page background |
| `bg.surface` | `#FFFFFF` | `#131924` | Cards, panels, drawers |
| `bg.subtle` | `#EEF2F6` | `#1C2433` | Inputs, secondary containers |
| `border.default` | `#D8E0EA` (1px) | `#283244` (1px) | Card & table hairlines |
| `text.primary` | `#0F172A` | `#F1F5F9` | Headings, values (`>= 7:1` contrast) |
| `text.secondary` | `#475569` | `#94A3B8` | Labels, metadata (`>= 4.5:1` WCAG AA) |
| `brand.primary` | `#1E3A8A` (hover `#1E40AF`) | `#3B82F6` (hover `#60A5FA`) | Primary buttons, active nav |
| `status.green` (`Healthy`) | `#15803D` on `#DCFCE7` | `#4ADE80` on `#052E16` | Active & verified healthy state |
| `status.yellow` (`Needs attention`) | `#B45309` on `#FEF3C7` | `#FBBF24` on `#451A03` | Upcoming expiry / service due soon / incomplete optional verification |
| `status.red` (`Action required`) | `#B91C1C` on `#FEE2E2` | `#F87171` on `#450A0A` | Integrity mismatch/missing, overdue task, closing return window |
| `status.grey` (`Pending / Unknown`) | `#475569` on `#E2E8F0` | `#94A3B8` on `#1E293B` | Pending review, unknown coverage, missing proof |
| `warranty.expired` | `#475569` on `#F1F5F9` | `#94A3B8` on `#1E293B` | **Neutral Slate — never red** |

- **Typography:** `Inter`, system-ui sans-serif; scale `12 / 14 / 16 / 20 / 28 px`; `font-variant-numeric: tabular-nums` on all currency amounts, serials, and dates.
- **Spacing, Radii & Elevation:** 4px spatial grid; `8px` radius on controls/inputs, `12px` on cards/modals; flat 1px borders at rest, subtle `shadow-sm` on raised dropdowns/drawers only.
- **Icons & Motion:** Lucide React (`1.75px` stroke); 150ms ease transitions (`prefers-reduced-motion: reduce` disables transitions).
- **Accessibility & Non-Colour Rule:** Every health, warranty, and integrity indicator renders **icon + text label + subtle border/dot**; `44x44px` minimum touch targets; explicit `<label>` + `aria-describedby` errors; full keyboard trap & Escape close on modals/drawers.
- **Strict Avoid List:** No hero gradients, glassmorphism blur layers, decorative blobs, fake social proof/counts, stock people photos, or visible tabs/buttons for unshipped features.

---

## 11. Complete Navigation and Screen Inventory

### Main Frontend Navigation Diagram

```mermaid
flowchart LR
  PUB["PublicLayout: / (Landing), /sample (Fictional Preview), /login, /register, /forgot-password, /reset-password, /verify-email, /passport/:token"]
  APP["AppLayout (Desktop Sidebar + Mobile Bottom Tab Bar + Top Bar)"]
  PUB -->|"Start Local (Stage A) or Login (Stage B)"| APP
  APP --> DASH["/app (Dashboard)"]
  APP --> ASSETS["/app/assets (All Assets)"]
  APP --> PLANNED["/app/planned (Planned Purchases)"]
  APP --> PROPS["/app/properties (Properties & Locations)"]
  APP --> MAINT["/app/maintenance (Calendar & Plans)"]
  APP --> DOCS["/app/documents (Documents Library)"]
  APP --> REPORTS["/app/reports (Reports & Exports)"]
  APP --> NOTIF["/app/notifications (Notifications Centre)"]
  APP --> AI["/app/assistant (AI Assistant, M7)"]
  APP --> SET["/app/settings (Workspace, Members, Backup, Billing, Privacy)"]
  APP --> FLOW["FlowLayout: /app/assets/new (Capture -> Extraction -> Verify -> Saved)"]
  ASSETS --> ADET["/app/assets/:id (Overview, Coverage, Maintenance/Service, Documents, Timeline, Passport)"]
  PROPS --> PDET["/app/properties/:id (Locations & Assets)"]
```

- **Desktop:** Persistent 240px left sidebar (`Dashboard`, `All Assets`, `Planned`, `Properties`, `Maintenance`, `Documents`, `Reports`, `AI Assistant` [M7], `Settings`), prominent `+ Add Asset` CTA, top bar with Workspace switcher, Property filter, Global Search (`Cmd/Ctrl+K`), and Notifications bell.
- **Mobile:** Bottom tab bar (`Dashboard`, `Assets`, central `+ Add` button, `Maintenance`, `More` drawer opening `Properties`, `Planned`, `Documents`, `Reports`, `AI`, `Settings`) with `env(safe-area-inset-bottom)` padding and zero horizontal overflow.

### Complete Screen Inventory (38 Screens)

| # | Screen & Route | Purpose, Key Fields & Actions | Permissions | Empty / Loading / Error States |
| --- | --- | --- | --- | --- |
| 1 | **Landing** `/` | Product pitch, Stage A instant entry (`Start locally — no account`), Stage B `Sign in`, link to `/sample` | Public | N/A / Static / Link fallback |
| 2 | **Sample Preview** `/sample` | Read-only interactive sandbox with clearly badged fictional household data (never mixed into user storage) | Public | Banner `"Sample household — your data is separate"` |
| 3 | **Login** `/login` | Email, password, `Forgot password?`, Stage B sign-in | Public (Stage B) | Inline Zod validation; constant `401` message |
| 4 | **Register** `/register` | Name, email, password (10+ chars), workspace creation prompt | Public (Stage B) | `409 EMAIL_TAKEN` inline alert |
| 5 | **Account Recovery** `/forgot-password`, `/reset-password` | Email request (`202` always) and token + new password reset form | Public (Stage B) | Expired/invalid token action link |
| 6 | **Email Verification** `/verify-email` | Consumes verification token (`POST /auth/verify-email`) + resend trigger | Public / Auth | Clear verified confirmation or resend button |
| 7 | **Onboarding** `/app/onboarding` | 3-step optional setup: Workspace name/currency/timezone, first Property, first Add Asset CTA | All roles (local or owner) | Skippable immediately |
| 8 | **Workspace Creation / Switcher** `/app/workspaces/new` | Create personal or household workspace, set currency/IANA timezone | Authenticated user | Form validation; instant switch |
| 9 | **Household Members** `/app/settings/members` | Member list (`role`, `status`), invite email, change role, remove member, transfer ownership | Owner / Admin (read-only for Editor/Viewer) | Empty invites state; confirmation modal for remove/transfer |
| 10 | **Property List** `/app/properties` | Cards for primary home, second home, rental, office; asset counts & overdue badge per property; `+ Add Property` | Viewer+ (edit: Admin+) | Empty CTA `"Add your first home or property"` |
| 11 | **Property Details** `/app/properties/:id` | Property metadata, property documents (deed/lease/insurance), nested `Location` tree, property assets | Viewer+ (edit: Admin+) | Empty rooms prompt + add room modal |
| 12 | **Location / Room Hierarchy** `/app/properties/:id/locations` | Tree editor (Floor -> Room -> Zone/Storage), move assets between locations | Viewer+ (edit: Editor/Admin+) | Unassigned movable assets bucket shown cleanly |
| 13 | **Dashboard** `/app` | Answers What do I own / Where is it / What needs attention: workspace & property selector, real metrics (Owned Assets, Active Coverages, Expiring <=30d, Maintenance Due, Needs Verification/Attention), quick actions, upcoming maintenance, recent purchases, spend summary, planned count | Viewer+ | First-time empty dashboard shows 3-line guide + `+ Add Asset` CTA; never shows fake metrics |
| 14 | **All Assets** `/app/assets` | 4:3 visual grid (photo/thumb/glyph, name, brand/model, purchase date, warranty line, next service, 4-state health badge); filters (health, warranty, property, location, category, lifecycle state, custodian); sort | Viewer+ | Empty CTA; skeleton grid; `"No matching assets"` reset filter |
| 15 | **Asset Detail** `/app/assets/:id` | Header + tabs: **Overview**, **Documents**, **Coverage**, **Maintenance & Service**, **Timeline**, **Passport** (M8). Actions: move location, change lifecycle state (`sold`/`returned`/etc.), edit | Viewer+ (private assets: Creator only; edit: Editor+) | Skeleton tabs; `404` clean back link |
| 16 | **Add Asset / Capture** `/app/assets/new` | `FlowLayout`: separate `Take Photo` (`capture="environment"`), `Upload Photo / PDF`, `Scan Barcode` (where supported), `Enter Manually`, workspace/property/location preselect | Editor+ (or local) | Quota warning banner if >80% |
| 17 | **OCR Progress** `/app/assets/new/scan` | Shows SHA-256 hashed confirmation + worker stages (`Decoding`, `Reading text`, `Extracting fields`), `Cancel & Enter Manually` button | Editor+ | Worker failure auto-routes to Verify/Manual with file kept |
| 18 | **OCR Verification** `/app/assets/new/review` | Split view: original image/PDF/decoded-HEIC preview on left, progressive-disclosure form on right; confidence `<0.5` highlighted `"Check this"`; multi-line-item checkboxes; `Confirm and save` | Editor+ | Missing fields remain blank; empty optional groups never block save |
| 19 | **Edit Asset** `/app/assets/:id/edit` | Edit user-confirmed asset fields, visibility (`workspace` vs `private`), custodian, lifecycle state, location | Editor+ / Creator | Unsaved-changes guard; `409 VERSION_CONFLICT` merge modal |
| 20 | **Purchase Details** `/app/purchases/:id` | Seller, GSTIN, invoice #, `YYYY-MM-DD`, subtotal/tax/total minor units, line items mapped to linked `Asset`s, linked `Document`s | Viewer+ (edit: Editor+) | Deleted-asset line items remain visible as historical receipt lines |
| 21 | **Planned Purchases** `/app/planned` | Wishlist grid separated from owned inventory; priority, expected price, budget vs spend, `"Convert to Owned Asset"` button | Viewer+ (edit: Editor+) | Empty CTA `"Track something you plan to buy"` |
| 22 | **Documents Library** `/app/documents` | Search across filename + `extraction.rawText`, filter by `documentType` & `integrity.status`, linked assets/purchases, clear `rawText` privacy action | Viewer+ (edit: Editor+) | Empty state; search highlight |
| 23 | **Document Preview & Audit** `/app/documents/:id` | High-res preview (PDFjs canvas, decoded HEIC preview, JPEG/PNG/WebP), download original (presigned URL in Stage B), SHA-256 display, `Verify Integrity` (M6), `Supersede`, complete `AuditLogs` drawer | Viewer+ (verify/supersede: Editor+) | Corrupt/missing R2 file shows `Action required` recovery guide |
| 24 | **Coverage / Warranty Details** `/app/assets/:id` (Coverage tab) | Lists all `Coverage` records (`manufacturer-warranty`, `extended-warranty`, `return-window`, `insurance-policy`), source (`user`/`invoice`/`computed`), document link, `+ Add Coverage` | Viewer+ (edit: Editor+) | `"No coverage recorded"` + `"Mark no warranty applies"` toggle |
| 25 | **Maintenance Calendar** `/app/maintenance` | Monthly/list calendar of due & overdue `MaintenancePlan`s across workspace/properties, filter by assignee/property, 1-click `"Complete & Log Service"` | Viewer+ (complete: Editor+) | Empty CTA `"Create a recurring maintenance plan"` |
| 26 | **Maintenance Plan Detail / Form** `/app/maintenance/plans/:id` | Title, `recurring` vs `one-time`, interval months, next due `YYYY-MM-DD`, assigned member, estimated cost | Editor+ | Validation errors inline |
| 27 | **Service Log & Repair History** `/app/assets/:id` (Maintenance tab) & `/app/maintenance/logs` | Chronological repair/service records, technician/provider, `costMinor`, warranty coverage flag, attached receipt documents, total maintenance spend | Viewer+ (add: Editor+) | `"No service logs yet"` |
| 28 | **Timeline** `/app/assets/:id` (Timeline tab) | Unified chronological stream (`purchased`, `moved`, `verified`, `coverage-added`, `service`, `integrity-checked`, `lifecycle-changed`) | Viewer+ | Empty state |
| 29 | **Notifications Centre** `/app/notifications` | Active & snoozed reminders (`warranty-ending`, `return-window-ending`, `service-due`, `document-attention`, `household-task`), actions: `Snooze`, `Dismiss`, `Mark Done` | User-scoped | `"You're all caught up"` |
| 30 | **Global Search** `Modal / /app/search` | Instant search across `Assets`, `Purchases`, `Documents` (`rawText`), `Locations`, `ServiceLogs` | Viewer+ (respects private assets) | Keyboard-navigable results; `"No results"` |
| 31 | **Reports & Exports** `/app/reports` | Spend by category/property/year, maintenance cost vs purchase price, Insurance Claim Inventory PDF/CSV generator, Tax/Warranty summary | Viewer+ | Works even on empty/partial datasets without fake numbers |
| 32 | **QR Passport Management** `/app/assets/:id` (Passport tab, M8) | `visibility` toggle (`private` default vs `link`), `sharedFields` allow-list checkboxes, expiry date, view count, `Generate/Rotate QR`, `Revoke` | Editor+ / Owner | Default state clearly shows `"Private — no active public link"` |
| 33 | **Public Passport View** `/passport/:token` | Clean read-only provenance card showing strictly allow-listed fields; zero prices, invoices, serials, or owner PII unless explicitly shared | Public (rate-limited) | Identical `404` for unknown, revoked, or expired tokens |
| 34 | **AI Assistant** `/app/assistant` (M7) | Grounded natural-language chat over workspace records, cited asset/document chips, suggested queries, remaining monthly AI credit meter, consent notice | Viewer+ (respects private assets!) | Explicit `"Data not found in your records"` fallback; provider error fallback |
| 35 | **Subscription & Billing** `/app/settings/billing` | Current plan (`Local Free`, `Cloud Individual`, `Household Plus`), storage & AI credit meters, INR/USD toggle, upgrade, **1-click self-serve cancel** | Owner (view: Admin) | Non-punitive downgrade status banner if over quota |
| 36 | **Settings & Privacy Controls** `/app/settings` | Theme (`light`/`dark`/`system`), workspace defaults (currency, timezone, health day thresholds), Stage A quota & Safari ITP notice, notification prefs, AI cloud consent toggle | Viewer+ (workspace settings: Admin+) | Immediate save toasts |
| 37 | **Migration & Backup / Restore** `/app/settings/data` | Export versioned ZIP, Restore ZIP (with SHA-256 verification summary), Stage A -> Stage B resumable uploader, explicit `"Clear local copy"` | Owner / Local user | Step progress bar + per-file retry |
| 38 | **Account Deletion** `/app/settings/account` | Change password, export personal data first, permanent account deletion (`DELETE /users/me` with password confirmation) | Authenticated user | Clear irreversible warning & ownership-transfer prompt if owning shared workspaces |

---

## 12. User Journeys and Workflows

### Purchase-to-Ownership Flow

```mermaid
flowchart LR
  P["1. Plan (optional PlannedPurchase)"] --> B["2. Purchase & Capture (separate Camera, Upload Photo/PDF, or Manual)"]
  B --> H["3. Immutable Ingestion (SHA-256 raw bytes + optional heic2any preview)"]
  H --> E["4. Extract (pdf.js text -> parser OR Tesseract/Cloud OCR -> InvoiceDraft)"]
  E --> V["5. Mandatory Verify (edit, pick line items, assign Property/Location, Confirm & Save)"]
  V --> O["6. Own & Track (Asset + Purchase + Coverage + 4-state Health)"]
  O --> M["7. Maintain & Protect (MaintenancePlan, ServiceLog, Reminders, Backups, AI Q&A, QR Passport)"]
```

### Add Asset / Add Purchase Progressive Disclosure

1. **Step 1 — Capture:** Renders four explicit buttons: **Take Photo** (`<input type="file" accept="image/*" capture="environment">`), **Upload File / PDF** (`<input type="file" accept="image/*,application/pdf,.heic,.heif">`), **Scan Barcode** (optional UPC/EAN lookup), and **Enter Manually**. Keeping camera and file-picker inputs separate ensures Android Chrome users can always pick existing gallery photos or PDFs.
2. **Step 2 — Extraction (non-blocking):** Computes SHA-256 immediately on exact raw bytes. Digital PDFs extract text via `pdf.js` straight to `InvoiceParser`; single images decode HEIC if needed, preprocess a transient copy, and run Tesseract.js in a Web Worker. Scanned PDFs in Stage A inform the user and route straight to manual entry with the hashed PDF attached (or offer Stage B `ServerOcrProvider` in M7).
3. **Step 3 — Verify & Link:** Displays original preview alongside the editable form. Essential fields (`name`, `category`, `acquisitionDate`, `propertyId/locationId`, `price/currency`, `seller`) appear first; expandable accordions hold identification (`brand`, `model`, `serialNumber`), multiple `Coverage` entries (`manufacturer-warranty`, `return-window`), and tax (`invoiceNumber`, `taxAmountMinor`, `sellerTaxId`). Multi-item invoices let the user select which line items instantiate distinct `Asset` records linked to one `Purchase` and one shared `Document`.
4. **Step 4 — Confirm & Save:** Writes `Asset` (`verified: true`, `verifiedAt`), `Purchase`, `Coverage`s, `Document` links, and `TimelineEvent`s atomically.

---

## 13. Frontend Architecture

**Monorepo Layout (TypeScript End-to-End):**

```text
lifto/
  shared/                             # Pure TS contracts shared by frontend & backend
    schemas/                          # Zod InputSchemas vs RecordSchemas (auth, workspace, property, location, asset, planned, purchase, document, coverage, maintenance, service, reminder, passport, ai, billing, sync)
    health/                           # Pure deterministic 4-dimension health engine & boundary helpers
    dates.ts                          # isValidCalendarDate(), timezone-safe YYYY-MM-DD comparison & arithmetic
    money.ts                          # Minor-unit integer helpers & ISO 4217 currency metadata
    permissions.ts                    # Pure RBAC role matrix helpers
    constants.ts                      # Categories, lifecycle states, default health thresholds, plan catalog
  frontend/
    src/
      app/                            # App.tsx, routes.tsx, providers.tsx, guards (RequireAuth, RequireWorkspaceRole)
      layouts/                        # PublicLayout, AppLayout, FlowLayout
      pages/                          # 38 route components (Section 11)
      features/                       # assets, planned, purchases, properties, locations, documents, coverages, maintenance, service, timeline, health, integrity, notifications, reports, assistant, billing, backup, migration, auth
      components/ui/                  # Accessible design-system primitives
      data/
        repositories/                 # Typed async interfaces for all domain entities
        local/                        # Dexie v1..vN database + Local*Repository implementations
        api/                          # Axios instance (in-memory Bearer + single-flight refresh lock + offline outbox) + Api*Repository
        createRepositories.ts         # Mode switch (VITE_DATA_MODE=local|api)
        errors.ts                     # Typed domain errors (NotFound, Validation, StorageQuota, VersionConflict, Forbidden, Unauthorized, Network)
      ocr/                            # OcrProvider, TesseractProvider, ServerOcrProvider, pdfText.ts, heicDecode.ts, preprocess.ts, parser/, InvoiceExtractionService.ts
      lib/                            # uuid.ts, sha256.ts, zip.ts (fflate), storageQuota.ts
  backend/                            # Express + TS modular monolith (Section 14)
```

**Strict Dependency Rules:**
1. `pages/` and `features/` never import `dexie`, `axios`, `tesseract.js`, `pdfjs-dist`, or `heic2any` directly; all data flows through `RepositoriesContext` and `ExtractionService`.
2. **State Management:** TanStack Query manages all async repository data (`['workspace', workspaceId, 'assets', query]`); React Hook Form + `@hookform/resolvers/zod` validates against `shared/schemas/*InputSchema` (keeping server-injected `userId`/`workspaceId` out of client form schemas); `AuthContext` holds short-lived `accessToken` strictly in memory; `LocalStorage` stores only lightweight UI preferences (`lifto.theme`, `lifto.activeWorkspaceId`, `lifto.lastBackupAt`).
3. **Single-Flight Refresh Interceptor:** When Axios receives `401 TOKEN_EXPIRED`, a shared promise lock issues one `POST /auth/refresh` (sending `withCredentials: true` + `X-Requested-With: lifto-spa`), updates `AuthContext`, and replays queued requests without parallel refresh race conditions.

---

## 14. Backend Architecture

**Modular Monolith (Node.js + Express + TypeScript):**

```text
backend/src/
  server.ts                           # Connects MongoDB, boots HTTP server, graceful SIGTERM shutdown
  app.ts                              # Express pipeline (exportable for Supertest)
  config/                             # env.ts (Zod fail-fast), db.ts, storage.ts, ai.ts, mail.ts
  middleware/
    requestId.ts  helmet  cors  cookieParser  rateLimit
    auth.ts                           # Verifies Bearer JWT (pinned HS256), sets req.user = { id }
    workspaceAuth.ts                  # Resolves WorkspaceMembership, enforces role & active status
    csrfGuard.ts                      # Validates Origin/Referer allow-list + X-Requested-With on cookie endpoints
    validate.ts                       # Zod params/query/body parser; strips unknowns; rejects $-keys & dotted keys
    upload.ts                         # Multer memoryStorage + independent magic-byte validation for original/preview/thumb
    errorHandler.ts                   # Maps ApiError / Mongoose / Multer / Zod to uniform { error: { code, message, details? } }
  modules/
    auth/  users/  workspaces/  properties/  locations/  assets/  planned/
    purchases/  documents/  coverages/  maintenance/  service-logs/  timeline/
    audit/  notifications/  reports/  passports/  assistant/  billing/  sync/  internal/
  providers/
    storage/   StorageProvider.ts  S3Provider.ts (R2)  LocalDiskProvider.ts (dev only)
    ocr/       OcrProvider.ts  AzureInvoiceAdapter.ts  TextractAdapter.ts
    llm/       LlmProvider.ts  OpenAiAdapter.ts  GeminiAdapter.ts  ClaudeAdapter.ts
    mail/      mailer.ts (Nodemailer -> Resend/SES)  templates/
    push/      webPushProvider.ts (VAPID)
```

**Cross-Module Boundary Rule:** Controllers invoke only their own module’s service; services communicate across domains solely via public service interfaces (never querying another module’s Mongoose model directly), preventing tight coupling while keeping single-process ACID transactions simple.

---

## 15. Database Architecture and ER Diagram

### Collection Strategy (19 Collections, Justified vs Embedded)

| Collection | Purpose | Justification (Why Separate vs Embedded) |
| --- | --- | --- |
| `Users` | Global identity, auth hashes, refresh token families, email verification & reset tokens | Cross-workspace identity; isolates credentials (`select: false`) |
| `Workspaces` | Household or personal tenant (`currency`, `timezone`, `settings`, `ownerUserId`) | Tenant boundary for multi-user collaboration and preferences |
| `WorkspaceMemberships` | `(workspaceId, userId, role, status)` + invite tokens | Many-to-many user/workspace mapping without bloating `Users` or `Workspaces` |
| `Properties` | Homes, rentals, offices under a workspace | Independent metadata, addresses, property-level documents & filters |
| `Locations` | Hierarchical spaces (`floor -> room -> zone/storage`) per property | Supports nested tree queries and location moves without rewriting assets |
| `Assets` | Canonical owned items (`visibility`, `custodianUserId`, `healthSnapshot`, `version`) | Primary queryable entity; `locationHistory` (bounded) and `catalogMeta` embedded |
| `PlannedPurchases` | Wishlist & intended buys | Isolated so unpurchased ideas never distort owned counts, spend, or health |
| `Purchases` | Transaction headers (`seller`, `sellerTaxId`, `invoiceNumber`, totals) + embedded `lineItems` | Groups multi-item invoices atomically; `lineItems` always read with receipt header |
| `Documents` | Immutable original file metadata, R2 keys, `extraction` (`rawText` <= 64 KB), `integrity`, `authenticity`, `auditRecent` (50) | Shared across `0..N` assets/purchases/properties; isolates extraction from edits |
| `Coverages` | Warranties, extended plans, return windows, insurance riders | An asset can hold multiple concurrent coverages with distinct documents |
| `MaintenancePlans` | Recurring or one-time maintenance tasks (`nextDueDate`, `assignedMemberUserId`) | Supports multiple independent schedules per asset or property |
| `ServiceLogs` | Completed maintenance/repair records (`costMinor`, `coveredByCoverageId`, `documentIds`) | Unbounded time-series repair history and cost rollups |
| `TimelineEvents` | Chronological product/property activity stream | Fast single-query timeline view; rebuildable from source collections |
| `AuditLogs` | Complete, unbounded append-only security/integrity/ownership audit log | Fixes Rev 3’s 200-entry cap conflict; preserves full compliance history |
| `ReminderLogs` | Idempotent notification state (`shown`, `processing`, `sent`, `snoozed`, `dismissed`, `done`, `failed`, `uncertain-delivery`) | Enforces unique delivery keys and retry backoff across channels |
| `QRPassports` | Public sharing tokens (`tokenHash`, `sharedFields`, `expiresAt`, `revokedAt`) | Isolates public unauthenticated lookup from private `Assets` |
| `AIUsageLedger` | Monthly AI token/credit/cost metering & consent log per workspace | Enforces per-household AI budgets and billing entitlements |
| `SubscriptionEntitlements` | Plan tier, storage/member/property/AI caps, billing state, downgrade grace | Vendor-agnostic billing decoupling |
| `OutboxJobs` | Background task queue (R2 orphan cleanup, email dispatches, daily health sweep) | Ensures crash-resilient compensation without needing Redis/RabbitMQ initially |

*(Note: `AuditLogs` + `OutboxJobs` bring the total to 19 lean collections, all scoped by `workspaceId` where applicable except `Users` and global `SubscriptionEntitlements` lookup.)*

### Entity-Relationship Diagram

```mermaid
erDiagram
  USER ||--o{ WORKSPACE_MEMBERSHIP : holds
  WORKSPACE ||--o{ WORKSPACE_MEMBERSHIP : grants
  WORKSPACE ||--o| SUBSCRIPTION_ENTITLEMENT : governed_by
  WORKSPACE ||--o{ PROPERTY : contains
  PROPERTY ||--o{ LOCATION : defines
  WORKSPACE ||--o{ ASSET : owns
  PROPERTY ||--o{ ASSET : houses
  LOCATION ||--o{ ASSET : locates
  WORKSPACE ||--o{ PLANNED_PURCHASE : plans
  PLANNED_PURCHASE ||--o| ASSET : converts_to
  WORKSPACE ||--o{ PURCHASE : records
  PURCHASE }o--o{ ASSET : links_via_lineItems
  ASSET }o--o{ DOCUMENT : links_via_assetIds
  PURCHASE }o--o{ DOCUMENT : attaches_via_purchaseIds
  ASSET ||--o{ COVERAGE : protected_by
  DOCUMENT ||--o{ COVERAGE : evidences
  ASSET ||--o{ MAINTENANCE_PLAN : schedules
  ASSET ||--o{ SERVICE_LOG : logs
  MAINTENANCE_PLAN ||--o{ SERVICE_LOG : fulfilled_by
  ASSET ||--o{ TIMELINE_EVENT : emits
  ASSET ||--o| QR_PASSPORT : shares_via
  WORKSPACE ||--o{ REMINDER_LOG : tracks
  WORKSPACE ||--o{ AI_USAGE_LEDGER : meters
  WORKSPACE ||--o{ AUDIT_LOG : records
```

---

## 16. Data Schemas and Indexes

**Cross-Cutting Validation & Policy Rules:**
1. **Calendar Dates (`YYYY-MM-DD`):** Every date-only field (`acquisitionDate`, `purchaseDate`, `startDate`, `endDate`, `nextDueDate`, `lastCompletedDate`, `serviceDate`, `dueDate`) passes `isValidCalendarDate(val)` in `shared/dates.ts`—checking `/^\d{4}-\d{2}-\d{2}$/` **and** verifying `Date.UTC(y, m - 1, d)` round-trips identically (rejecting `2026-02-30` or `2026-04-31`). Comparisons run against the `Workspace.timezone` IANA local calendar date.
2. **Instant Timestamps:** System events (`createdAt`, `updatedAt`, `ingestedAt`, `uploadedAt`, `verifiedAt`, `sentAt`, `occurredAt`, `expiresAt`, `revokedAt`, `deletedAt`) use UTC `Date` (`ISO-8601 Z`).
3. **Money & Currency:** All monetary fields use integer minor units (`*Minor`, `z.number().int().nonnegative()`) paired with 3-letter uppercase ISO 4217 `currency`.
4. **Optimistic Concurrency & Soft Delete:** Mutable primary entities (`Asset`, `Purchase`, `Coverage`, `MaintenancePlan`, `PlannedPurchase`) carry `version: Number` (incremented on update; optional `If-Match` check returns `409 VERSION_CONFLICT`) and `deletedAt?: Date`. Soft-deleted records purge permanently after 30 days (or immediately on `permanent=true` / account deletion).

### Key Mongoose Schemas (Canonical Specifications)

- **`Users`:** `name` (1..80), `email` (unique, lowercased), `passwordHash` (`select: false`, bcryptjs cost 12), `emailVerified` (`Boolean`, default `false`), `emailVerificationToken: { tokenHash, expiresAt }`, `resetToken: { tokenHash, expiresAt }`, `preferences: { theme: 'light'|'dark'|'system', defaultCurrency, locale }`, `refreshTokens: [{ tokenHash, familyId, expiresAt, userAgent, createdAt }]` (max 10 sessions), `pushSubscriptions: [{ endpoint, keys, userAgent, createdAt }]`, `lastLoginAt`. Index: unique `{ email: 1 }`.
- **`Workspaces`:** `clientId` (UUIDv4, unique), `name` (1..80), `type: 'personal'|'household'`, `ownerUserId` (ObjectId), `currency` (3-char, default `'INR'`), `locale` (default `'en-IN'`), `timezone` (valid IANA string, default `'Asia/Kolkata'`), `settings: { health: { warrantyExpiringDays: 30, returnWindowAlertDays: 7, serviceDueSoonDays: 14 }, ai: { cloudOcrEnabled: false, assistantEnabled: false, monthlyCreditCap: number } }`, `deletedAt`. Indexes: unique `{ clientId: 1 }`, `{ ownerUserId: 1 }`.
- **`WorkspaceMemberships`:** `clientId`, `workspaceId`, `userId?` (null until invite accepted), `invitedEmail`, `role: 'owner'|'admin'|'editor'|'viewer'`, `status: 'invited'|'active'|'revoked'`, `inviteTokenHash?`, `inviteExpiresAt?`, `invitedByUserId`, `acceptedAt`, `revokedAt`. Indexes: unique sparse `{ workspaceId: 1, userId: 1 }`; `{ workspaceId: 1, status: 1 }`; `{ userId: 1, status: 1 }`.
- **`Properties`:** `clientId`, `workspaceId`, `name` (1..80), `type: 'primary-home'|'second-home'|'rental'|'office'|'vehicle-garage'|'other'`, `address?` (max 300), `notes?`, `documentIds: [String]`, `deletedAt`. Unique `{ workspaceId: 1, clientId: 1 }`.
- **`Locations`:** `clientId`, `workspaceId`, `propertyId`, `parentLocationId?`, `name` (1..80), `kind: 'floor'|'room'|'zone'|'storage'|'outdoor'|'custom'`, `deletedAt`. Unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, propertyId: 1 }`.
- **`Assets`:** `clientId`, `workspaceId`, `createdByUserId`, `visibility: 'workspace'|'private'` (default `'workspace'`), `custodianUserId?`, `propertyId?`, `locationId?`, `locationHistory: [{ fromLocationId?, toLocationId?, movedAt, movedByUserId }]` (capped latest 50 moves), `purchaseId?`, `purchaseLineItemId?`, `name` (1..120), `brand?`, `model?`, `serialNumber?`, `barcode?`, `category` (`electronics|appliance|furniture|vehicle|tools|camera-personal|collectible|other`), `lifecycleState` (`owned|in-maintenance|in-repair|transferred|sold|disposed|returned|replaced`), `replacedByAssetId?`, `acquisitionDate` (`YYYY-MM-DD`, validated), `valuationMinor?`, `currency`, `noWarrantyExpected` (`Boolean`, default `false`), `noDocumentExpected` (`Boolean`, default `false`), `primaryDocumentId?`, `photoDocumentId?`, `ocrStatus` (`none|pending|succeeded|failed|skipped`), `ocrConfidence?`, `verified` (`Boolean`), `verifiedAt?`, `editedAfterOcr: [String]`, `healthSnapshot: { warranty, service, integrity, attention, primaryReasonCode, primaryReason, computedForDate: 'YYYY-MM-DD', computedAt: Date }`, `tags: [String]`, `notes?`, `version` (`Integer`, default `1`), `deletedAt`. Indexes: unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, deletedAt: 1, lifecycleState: 1, createdAt: -1 }`; `{ workspaceId: 1, propertyId: 1, locationId: 1 }`; `{ workspaceId: 1, 'healthSnapshot.attention': 1, 'healthSnapshot.computedForDate': 1 }`; text `{ name: 'text', brand: 'text', model: 'text', serialNumber: 'text', tags: 'text' }`.
- **`PlannedPurchases`:** `clientId`, `workspaceId`, `createdByUserId`, `visibility`, `targetPropertyId?`, `targetLocationId?`, `name`, `category`, `priority: 'low'|'medium'|'high'`, `expectedPriceMinor?`, `budgetMinor?`, `currency`, `status: 'planned'|'researching'|'ready'|'purchased'|'cancelled'`, `convertedAssetId?`, `notes?`, `version`, `deletedAt`. Unique `{ workspaceId: 1, clientId: 1 }`.
- **`Purchases`:** `clientId`, `workspaceId`, `createdByUserId`, `sellerName?`, `sellerTaxId?`, `invoiceNumber?`, `purchaseDate` (`YYYY-MM-DD`), `subtotalMinor?`, `taxAmountMinor?`, `totalAmountMinor?`, `currency`, `paymentMethodHint?`, `documentIds: [String]`, `lineItems: [{ lineItemId, description, quantity, unitPriceMinor?, totalMinor?, linkedAssetIds: [String] }]`, `version`, `deletedAt`. Unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, purchaseDate: -1 }`.
- **`Documents`:** `clientId`, `workspaceId`, `uploadedByUserId`, `assetIds: [String]`, `purchaseIds: [String]`, `propertyIds: [String]`, `documentType` (`invoice|warranty-card|manual|insurance|service-receipt|condition-photo|other`), `originalFilename`, `mimeType` (`image/jpeg|image/png|image/webp|image/heic|image/heif|application/pdf`), `sizeBytes` (`1..10485760`), `sha256` (64 hex), `storageBackend` (`indexeddb|r2|s3|local-disk`), `storageKey`, `previewKey?`, `previewMimeType?` (`image/jpeg|image/png|image/webp`), `previewSha256?`, `thumbnailKey?`, `thumbnailSha256?`, `uploadState: 'pending-upload'|'active'|'orphan-cleanup'|'superseded'|'deleted'`, `ingestedAt`, `uploadedAt`, `supersedesId?`, `extraction: { ocrStatus, ocrProvider, ocrConfidence, extractedAt, fields, lineItems, rawText (max 65536 chars nullable), rawTextTruncated, rawTextClearedAt }`, `integrity: { status: 'unchecked'|'verified'|'mismatch'|'file-missing', lastCheckedAt?, lastComputedSha256? }`, `authenticity: { status: 'not-verified'|'verified'|'failed'|'not-applicable', method?, checkedAt?, reference? }`, `ingestedAudit` (immutable initial entry), `auditRecent` (latest 50 entries preview), `deletedAt`. Indexes: unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, assetIds: 1 }`; `{ workspaceId: 1, sha256: 1 }`; `{ uploadState: 1, createdAt: 1 }` (for orphan sweeper); text `{ originalFilename: 'text', 'extraction.rawText': 'text' }`.
- **`Coverages`:** `clientId`, `workspaceId`, `assetId`, `kind: 'manufacturer-warranty'|'extended-warranty'|'return-window'|'insurance-policy'|'service-contract'`, `provider?`, `policyNumber?`, `startDate?` (`YYYY-MM-DD`), `endDate?` (`YYYY-MM-DD`), `durationMonths?`, `source: 'user'|'invoice'|'computed'|'verified-external'`, `documentId?`, `termsSummary?`, `status: 'active'|'claimed'|'expired'|'cancelled'`, `version`, `deletedAt`. Unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, assetId: 1 }`; `{ workspaceId: 1, endDate: 1 }`.
- **`MaintenancePlans`:** `clientId`, `workspaceId`, `assetId?`, `propertyId?`, `title` (1..120), `kind: 'recurring'|'one-time'`, `intervalMonths?`, `nextDueDate` (`YYYY-MM-DD`), `lastCompletedDate?` (`YYYY-MM-DD`), `assignedMemberUserId?`, `estimatedCostMinor?`, `currency`, `active: Boolean`, `version`, `deletedAt`. Unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, nextDueDate: 1, active: 1 }`.
- **`ServiceLogs`:** `clientId`, `workspaceId`, `assetId`, `maintenancePlanId?`, `performedByMemberUserId?`, `type: 'maintenance'|'repair'|'warranty-claim'|'inspection'|'upgrade'`, `serviceDate` (`YYYY-MM-DD`), `provider?`, `description`, `costMinor?`, `currency`, `coveredByCoverageId?`, `outcome: 'resolved'|'pending'|'replaced'|'rejected'`, `documentIds: [String]`, `deletedAt`. Unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, assetId: 1, serviceDate: -1 }`.
- **`TimelineEvents`:** `clientId`, `workspaceId`, `assetId?`, `propertyId?`, `type`, `occurredAt` (Date), `actorUserId?`, `title`, `detail`, `refType`, `refId`, `system: Boolean`. Unique `{ workspaceId: 1, clientId: 1 }`; `{ workspaceId: 1, assetId: 1, occurredAt: -1 }`.
- **`AuditLogs` (Unbounded Append-Only):** `clientId`, `workspaceId`, `entityType`, `entityId`, `at` (Date), `action`, `actorUserId?`, `detail`. Index: `{ workspaceId: 1, entityType: 1, entityId: 1, at: -1 }`.
- **`ReminderLogs`:** `clientId`, `workspaceId`, `targetUserId?`, `assetId?`, `maintenancePlanId?`, `coverageId?`, `kind` (`warranty-ending|return-window-ending|service-due|repair-followup|document-attention|household-task`), `dueDate` (`YYYY-MM-DD`), `channel: 'in-app'|'email'|'web-push'`, `status: 'shown'|'processing'|'sent'|'snoozed'|'dismissed'|'done'|'failed'|'uncertain-delivery'`, `snoozedUntil`, `sentAt`, `attemptCount`, `lastAttemptAt`, `nextRetryAt`, `providerMessageId?`, `error?`. Unique `{ workspaceId: 1, targetUserId: 1, assetId: 1, maintenancePlanId: 1, coverageId: 1, kind: 1, dueDate: 1, channel: 1 }`.
- **`QRPassports` (M8):** `clientId`, `workspaceId`, `assetId`, `tokenHash` (unique), `tokenPrefix`, `visibility: 'private'|'link'`, `sharedFields` (allow-list), `expiresAt`, `revokedAt`, `lastViewedAt`, `viewCount`.
- **`AIUsageLedger` (M7):** `clientId`, `workspaceId`, `userId`, `monthKey` (`YYYY-MM`), `feature: 'ocr-cloud'|'assistant-chat'|'photo-identify'|'doc-summarize'`, `provider`, `model`, `inputTokens`, `outputTokens`, `creditsCharged`, `estimatedCostUsdMicros`, `createdAt`. Index: `{ workspaceId: 1, monthKey: 1 }`.
- **`SubscriptionEntitlements` (M8):** `workspaceId` (unique), `planTier: 'local-free'|'cloud-individual'|'household-plus'`, `status: 'active'|'past-due'|'grace-readonly'|'cancelled'`, `billingProvider?`, `providerCustomerId?`, `providerSubId?`, `storageQuotaBytes`, `maxMembers`, `maxProperties`, `monthlyAiCredits`, `currentPeriodEnd`, `gracePeriodEndsAt`.
- **`OutboxJobs`:** `jobType: 'r2-orphan-delete'|'email-send'|'health-recompute'`, `payload`, `status: 'pending'|'processing'|'done'|'dead'`, `runAfter`, `attempts`, `lastError`. Index: `{ status: 1, runAfter: 1 }`.

---

## 17. REST API Specification

**Conventions:** Base path `/api/v1`. All `:id` and `:wid` parameters are `clientId` (UUIDv4). Every workspace route checks `WorkspaceMembership` (`workspaceAuth`). Private assets return `404` to non-creators. Pagination uses `page` (default `1`) and `limit` (default `20`, max `100`).

| Module | Endpoint | Auth & Role | Request / Query | Response / Idempotency | Errors | Milestone |
| --- | --- | --- | --- | --- | --- | --- |
| **Auth** | `POST /auth/register` | Public | `{ name, email, password (10+) }` | `201 { user, accessToken }` + refresh cookie + sends verification email | `400`, `409` | M4 |
| | `POST /auth/verify-email` | Public | `{ token }` | `200 { emailVerified: true }` | `400 TOKEN_INVALID` | M4 |
| | `POST /auth/resend-verification` | JWT | none | `202` | `429` | M4 |
| | `POST /auth/login` | Public | `{ email, password }` | `200 { user, accessToken }` + refresh cookie | `400`, `401` | M4 |
| | `POST /auth/refresh` | Cookie + CSRF | none | `200 { accessToken }` + rotated cookie (reuse revokes family) | `401` | M4 |
| | `POST /auth/logout` | JWT + CSRF | none | `204` | `401` | M4 |
| | `POST /auth/forgot-password` | Public | `{ email }` | `202` always (sends Nodemailer reset) | `429` | M4 |
| | `POST /auth/reset-password` | Public | `{ token, password }` | `204` (revokes all refresh tokens) | `400` | M4 |
| **Users** | `GET /users/me` / `PATCH /users/me` | JWT | `{ name?, preferences? }` | `200 { data: user }` | `400`, `401` | M4 |
| | `PATCH /users/me/password` | JWT | `{ currentPassword, newPassword }` | `204` (revokes all refresh tokens) | `401` | M4 |
| | `DELETE /users/me` | JWT | `{ password }` | `204` (deletes personal workspaces or blocks until shared workspaces transferred) | `401`, `409 OWNS_SHARED_WORKSPACE` | M4 |
| **Workspaces** | `GET /workspaces` / `POST /workspaces` | JWT | `{ clientId, name, type, currency, timezone }` | `200` / `201` (idempotent on `clientId`) | `400`, `409` | M4/M5 |
| | `PATCH /workspaces/:wid` / `DELETE /workspaces/:wid` | Admin+ / Owner | `{ name?, settings?, password? }` | `200` / `204` | `403`, `404` | M5 |
| | `GET/POST /workspaces/:wid/members` | Viewer+ / Admin+ | `{ email, role }` | `200` / `201` invite sent | `403`, `409` | M5 |
| | `POST /workspaces/invites/accept` | JWT | `{ token }` | `200 { membership }` | `400`, `403` | M5 |
| | `PATCH /workspaces/:wid/members/:uid` / `DELETE` | Admin+ | `{ role }` | `200` / `204` | `403`, `404` | M5 |
| | `POST /workspaces/:wid/transfer-ownership` | Owner | `{ targetUserId, password }` | `200` | `401`, `403` | M5 |
| **Properties & Locations** | `GET/POST /workspaces/:wid/properties` | Viewer+ / Admin+ | `{ clientId, name, type, address? }` | `200` / `201` | `400`, `403` | M5 |
| | `PATCH/DELETE /workspaces/:wid/properties/:id` | Admin+ | `{ name?, type?, address? }` | `200` / `204` | `403`, `404` | M5 |
| | `GET/POST /workspaces/:wid/properties/:id/locations` | Viewer+ / Editor+ | `{ clientId, parentLocationId?, name, kind }` | `200` / `201` | `400`, `404` | M5 |
| | `PATCH/DELETE /workspaces/:wid/locations/:id` | Editor+ | `{ name?, parentLocationId?, kind? }` | `200` / `204` | `404` | M5 |
| **Assets & Planned** | `GET /workspaces/:wid/assets` | Viewer+ | Query: `q`, `propertyId`, `locationId`, `category`, `lifecycleState`, `health`, `warranty`, `page`, `limit`, `sort` | `200` paged (filters out other members' `private` assets) | `400` | M4 |
| | `POST /workspaces/:wid/assets` | Editor+ | `AssetInputSchema` incl. `clientId` | `201` (idempotent on `{ workspaceId, clientId }`) | `400`, `409` | M4 |
| | `GET/PATCH/DELETE /workspaces/:wid/assets/:id` | Viewer+ / Editor+ | `If-Match` / `version` check; `permanent?` | `200` / `204` (unlinks shared Docs/Purchases) | `404`, `409 VERSION_CONFLICT` | M4 |
| | `POST /workspaces/:wid/assets/:id/move` | Editor+ | `{ propertyId?, locationId? }` | `200` (updates `locationHistory` + `TimelineEvent`) | `404` | M5 |
| | `GET/POST/PATCH/DELETE /workspaces/:wid/planned` & `POST .../convert` | Viewer+ / Editor+ | `PlannedPurchaseInputSchema` | `200` / `201` (`convert` creates `Asset` atomically) | `400`, `404` | M5 |
| **Purchases** | `GET/POST/PATCH/DELETE /workspaces/:wid/purchases` | Viewer+ / Editor+ | `PurchaseInputSchema` incl. `lineItems[]` | `200` / `201` | `400`, `404` | M4 |
| **Documents & Integrity** | `POST /workspaces/:wid/documents` | Editor+ | Multipart: `file` (<=10MB), optional `preview` (<=2MB image), optional `thumbnail` (<=256KB image), `clientId`, `sha256`, `previewSha256?`, `thumbnailSha256?`, `documentType`, `assetIds[]`, `purchaseIds[]`, `supersedesId?`, `extraction?` | `201` / `200` idempotent (Two-Phase pending-upload -> R2 -> active) | `413`, `415`, `422 HASH_MISMATCH` | M4 |
| | `GET /workspaces/:wid/documents` | Viewer+ | Query: `documentType`, `integrityStatus`, `q`, `page`, `limit` | `200` paged | `400` | M4 |
| | `GET /workspaces/:wid/documents/:id/download-url` | Viewer+ | Query: `disposition=inline\|attachment`, `variant=original\|preview\|thumbnail` | `200 { url, expiresAt }` (5-min presigned R2 URL) | `404` | M4 |
| | `PATCH /workspaces/:wid/documents/:id/links` | Editor+ | `{ linkAssetIds?, unlinkAssetIds?, linkPurchaseIds?, unlinkPurchaseIds? }` | `200` + `AuditLog` | `404` | M4 |
| | `DELETE /workspaces/:wid/documents/:id/extracted-text` | Editor+ | none | `200` (clears `rawText`, retains file & `sha256`) | `404` | M4 |
| | `DELETE /workspaces/:wid/documents/:id` | Editor+ | Query: `permanent?` | `204` | `404`, `409 STILL_REFERENCED` | M4 |
| | `POST /workspaces/:wid/documents/:id/verify-integrity` | Editor+ | none | `200` (streams R2 original, recomputes SHA-256, updates `AuditLogs` & `healthSnapshot`) | `404` | M6 |
| **Coverages, Maintenance & Service** | `GET/POST/PATCH/DELETE /workspaces/:wid/coverages` | Viewer+ / Editor+ | `CoverageInputSchema` (`assetId`, `kind`, `startDate`, `endDate`) | `200` / `201` (recomputes asset `healthSnapshot`) | `400`, `404` | M4/M6 |
| | `GET/POST/PATCH/DELETE /workspaces/:wid/maintenance-plans` | Viewer+ / Editor+ | `MaintenancePlanInputSchema` | `200` / `201` | `400`, `404` | M6 |
| | `GET/POST/PATCH/DELETE /workspaces/:wid/service-logs` | Viewer+ / Editor+ | `ServiceLogInputSchema` (`costMinor`, `serviceDate`, `maintenancePlanId?`) | `200` / `201` (advances plan `nextDueDate` + timeline) | `400`, `404` | M6 |
| | `GET /workspaces/:wid/assets/:id/timeline` & `GET .../audit` | Viewer+ | Query: `page`, `limit`, `type?` | `200` paged | `404` | M6 |
| **Reminders** | `GET /workspaces/:wid/reminders` | Viewer+ | Query: `status?` | `200` (derived due items merged with `ReminderLogs`) | `400` | M6 |
| | `PATCH /workspaces/:wid/reminders/:id` | Viewer+ (own/workspace) | `{ kind, dueDate, assetId?, maintenancePlanId?, coverageId?, action: 'snooze'\|'dismiss'\|'done', snoozedUntil? }` | `200` | `400`, `404` | M6 |
| **AI & OCR** | `POST /workspaces/:wid/invoices/extract` | Editor+ | Multipart: `file`, `consentConfirmed: true` | `200 { data: InvoiceDraft }` (charged to `AIUsageLedger`) | `402 AI_QUOTA_EXCEEDED`, `422`, `503` | M7 |
| | `POST /workspaces/:wid/assistant/query` | Viewer+ | `{ prompt, conversationId?, consentConfirmed: true }` | `200 { answer, citations: [{ type, clientId, title }], creditsUsed }` | `402`, `429`, `503` | M7 |
| | `GET /workspaces/:wid/ai/usage` | Viewer+ | Query: `month?` | `200 { usedCredits, capCredits, breakdown }` | `403` | M7 |
| **Sync, Export, Reports & Billing** | `POST /workspaces/:wid/sync/import/batch` | Owner | `{ properties, locations, assets, plannedPurchases, purchases, coverages }` | `200 { created, skipped, failed }` (idempotent on `clientId`) | `400`, `413` | M4 |
| | `GET /workspaces/:wid/export` | Viewer+ (private excluded unless own) | Query: `format=zip\|csv` | `200` streaming ZIP (`manifest.json` v4 + files) or CSV | `403` | M8 |
| | `GET /workspaces/:wid/reports/insurance` | Viewer+ | Query: `propertyId?` | `200` PDF/JSON valuation & proof summary | `403` | M8 |
| | `GET /workspaces/:wid/billing` / `POST .../cancel` | Owner (view Admin) | `{}` | `200` (1-click cancel; never deletes user records) | `403` | M8 |
| **Passports & Internal** | `POST/DELETE /workspaces/:wid/assets/:id/passport` & `GET /passport/:token` | Editor+ / Public | `{ visibility, sharedFields[], expiresAt? }` | `201` / `204` / `200` allow-listed view (`404` invalid/revoked/expired) | `404` | M8 |
| | `POST /internal/reminders/run` · `/internal/health/recompute` · `/internal/storage/reconcile` | `X-Internal-Secret` | none | `200 { processed, errors }` | `401` | M4/M6 |

---

## 18. AI / GPT Architecture

**Architectural Mandate:** AI accelerates extraction, categorisation, and grounded Q&A, but **deterministic TypeScript code** always computes dates, minor-unit money totals, health states, and reminder schedules. No LLM is ever allowed to mutate records without explicit user review and confirmation.

### Five Isolated AI Abstractions

1. **`OcrProvider` (Document Extraction):** Extracts structured `InvoiceDraft`s (Azure Prebuilt Invoice / Textract / Tesseract).
2. **`LlmProvider` (Generative Reasoning & Chat):** Uniform interface `completeStructured(schema, messages)` and `chatWithTools(tools, messages)` with adapters:
   - **Primary:** **OpenAI GPT API** (`gpt-4o-mini` / `gpt-4.1-mini` tier for structured JSON & tool calling; `gpt-4o` escalation only for complex multi-page manual QA).
   - **Alternatives behind adapters:** **Google Gemini API** (`Gemini 2.0/2.5 Flash` paid tier) and **Anthropic Claude API** (`Claude Haiku / Sonnet`).
3. **`RetrievalService` (Grounded Search & Context Builder):** Queries authorised MongoDB records strictly filtered by `workspaceId`, role permissions, and `Asset.visibility` (excluding other members' `private` assets!) before assembling read-only context chunks.
4. **`AiToolExecutor`:** Executes **read-only** server tools (`searchAssets`, `getExpiringCoverages`, `sumMaintenanceSpend`, `findDocuments`, `getAssetHistory`). Write tools (`proposeAssetDraft`, `proposeMaintenancePlan`) return **uncommitted UI draft cards** requiring human click confirmation.
5. **`AiMeteringService` (`AIUsageLedger`):** Checks monthly `SubscriptionEntitlement.monthlyAiCredits` + `Workspace.settings.ai.monthlyCreditCap` prior to every provider call, records `inputTokens`, `outputTokens`, and `estimatedCostUsdMicros`, and degrades gracefully (`402 AI_QUOTA_EXCEEDED`) when exhausted.

### AI Retrieval & Grounded Assistant Diagram

```mermaid
sequenceDiagram
  participant U as Household Member
  participant API as Express Assistant Endpoint
  participant M as Membership & AI Budget Guard
  participant R as RetrievalService (MongoDB Scoped)
  participant L as LlmProvider (OpenAI API / Adapter)
  U->>API: POST /workspaces/:wid/assistant/query (prompt, consentConfirmed: true)
  API->>M: Verify membership, assistantEnabled consent, & AIUsageLedger quota
  M-->>API: Authorised (remaining credits)
  API->>R: Deterministic keyword/filter retrieval (workspaceId, excluding others' private assets)
  R-->>API: Authorised records + wrapped untrusted OCR snippets
  API->>L: System prompt (strict grounding + anti-injection rules) + authorised context
  L-->>API: Structured answer + record/document clientId citations
  API->>M: Log tokens & debit AIUsageLedger
  API-->>U: 200 { answer, citations[], creditsUsed } (or "Not found in records")
```

### Verified Provider Pricing & Data Retention Policies (Checked 2026-12-21)

*Note: ChatGPT / Gemini / Claude consumer web subscriptions are completely separate from paid developer API billing.*

| Provider | Verified Reference Pricing (per 1M tokens) | Model Training on API Data | Default Retention & ZDR |
| --- | --- | --- | --- |
| **OpenAI API (Primary)** | `gpt-4o-mini`: ~\$0.15 input / \$0.60 output; `gpt-4o`: ~\$2.50 input / \$10.00 output | **Never** trained on API data by default | 30-day abuse-monitoring retention; Zero Data Retention (ZDR) available via enterprise approval on eligible stateless endpoints |
| **Google Gemini API (Alt)** | `Gemini 2.0 Flash`: ~\$0.10–\$0.15 input / \$0.40–\$0.60 output; `Gemini 2.5 Flash`: ~\$0.30 input / \$2.50 output | **Paid / Vertex AI:** Never used for training. **(Free AI Studio tier IS used for training — strictly prohibited for LIFTO)** | 55-day abuse monitoring on standard paid logs; zero training under CDPA |
| **Anthropic Claude API (Alt)** | `Haiku` class: ~\$0.10–\$0.25 input / \$0.50–\$1.25 output; `Sonnet` class: ~\$2.00–\$3.00 input / \$10.00–\$15.00 output | **Never** trained on commercial API data by default | 30-day backend deletion; ZDR available via sales approval |

### Prompt-Injection, Hallucination & Privacy Controls

- **Untrusted Document Isolation:** `Document.extraction.rawText` and seller strings are delimited inside explicit `<untrusted_document_data>` XML blocks with system instructions prohibiting instruction execution from invoice text.
- **Explicit Cloud Consent:** No local or cloud invoice is ever sent to `LlmProvider` or cloud OCR unless `Workspace.settings.ai` opt-in and per-flow `consentConfirmed` are enabled.
- **Retention:** Conversation prompts/responses are stored ephemerally in session memory (or 30-day workspace-deletable history if persisted) and purged on workspace/account deletion.

---

## 19. OCR and Document Processing

### Document Ingestion & Extraction Pipeline

```mermaid
flowchart TD
  A["File chosen (Upload) or photo taken (Camera)"] --> H["Web Crypto computes SHA-256 on exact original bytes FIRST"]
  H --> B{"File type & size <= 10 MB"}
  B -->|"Unsupported / SVG"| X1["Reject cleanly + Manual Entry"]
  B -->|"PDF"| C["pdf.js extracts text layer (pages 1..5, no Stage A raster OCR)"]
  C --> C1{"Embedded text found?"}
  C1 -->|"Yes"| P["Rule-based InvoiceParser -> InvoiceDraft (needs-review)"]
  C1 -->|"No (Scanned PDF)"| C2{"Stage B + Cloud OCR consent?"}
  C2 -->|"No (Stage A)"| X2["Prompt user: Enter Manually or Take Photo (PDF kept & hashed)"]
  C2 -->|"Yes (M7)"| S["POST /invoices/extract -> Azure Prebuilt Invoice / Textract -> InvoiceDraft"]
  B -->|"Image / HEIC"| D0{"HEIC / HEIF?"}
  D0 -->|"Yes"| D1["heic2any decodes transient JPEG preview & OCR working image"]
  D0 -->|"No"| D2["Create transient working image"]
  D1 --> D2
  D2 --> D3["EXIF orient, downscale, grayscale/contrast"]
  D3 --> T["Tesseract.js Web Worker recognizes text"]
  T -->|"Text found"| P
  T -->|"Empty / Error"| X3["Manual Entry fallback (original bytes & SHA-256 preserved)"]
  P --> V["Verification Screen: user edits, splits line items, confirms"]
  S --> V
  V --> SAVE["Save Asset(s), Purchase, Coverage(s), Document + rawText (<= 64 KB)"]
```

- **Stage A Policy:** Single-image Tesseract.js in a reusable Web Worker + `pdf.js` embedded text only (`pages 1..5`) + `heic2any` HEIC decoding. Manual entry is always 1 tap away.
- **Stage B Primary Cloud OCR (`ServerOcrProvider`):** **Azure AI Document Intelligence (Prebuilt Invoice)** selected as primary adapter (F0 free tier: 500 pages/mo, 2 pages & 4 MB/doc; S0 paid: \$10.00/1,000 pages) with **AWS Textract (`AnalyzeExpense`)** (\$0.010/page after 3-month 100 pages/mo trial) as secondary adapter. Benchmarked on Indian GST and international invoices before S0 rollout.
- **Extracted Text Contract:** `Document.extraction.rawText` is capped at 65,536 chars (`rawTextTruncated` flag), indexed for search across both Dexie and MongoDB, and deletable per document (`DELETE .../extracted-text`) without harming the original file or `sha256`.

---

## 20. File Storage and Integrity

### R2 Storage Layout & Two-Phase Pending-Record Compensation

- **Document-Scoped Keys:** `workspaces/{workspaceId}/documents/{clientId}/original`, plus optional `.../preview` and `.../thumb`. Never scoped under a single `assetId`, ensuring multi-asset invoices never break when one asset is deleted.
- **Independent Derivative Validation (`upload.ts`):**
  - `file` (original): `<= 10 MB`, allow-listed magic bytes (`JPEG`, `PNG`, `WebP`, `HEIC`/`HEIF`, `PDF`); `sha256` verified (`422 HASH_MISMATCH`); SVG/HTML rejected (`415`).
  - `preview` (optional): `<= 2 MB`, **strictly image-only** magic bytes (`JPEG`, `PNG`, `WebP` only — never PDF/HEIC/SVG), independent `previewSha256` check.
  - `thumbnail` (optional): `<= 256 KB`, **strictly image-only** magic bytes (`JPEG`, `PNG`, `WebP`), independent `thumbnailSha256` check.
- **Two-Phase Upload & Compensation (Fixing Rev 3 Issue #3):**
  1. Insert MongoDB `Document` with `uploadState: 'pending-upload'` **before** writing bytes to R2.
  2. `PutObject` original (and validated derivatives) to private R2.
  3. Update MongoDB `Document` to `uploadState: 'active'` (and link `Asset`/`Purchase` inside a MongoDB transaction).
  4. **Compensation:** If step 2 fails, delete the `pending-upload` row. If step 3 fails, immediately call `StorageProvider.deleteObjects(keys)` in `catch`; if `deleteObjects` fails, enqueue an `OutboxJob` (`r2-orphan-delete`).
  5. **Scheduled Orphan Reconciliation (`POST /internal/storage/reconcile`):** Sweeps `pending-upload` rows older than 15 minutes (deleting any lingering R2 objects and DB rows) and deletes R2 keys marked `orphan-cleanup` or unreferenced after permanent purge.
- **Presigned Serving:** `GET /documents/:id/download-url` checks workspace membership + private-asset access, then signs a **5-minute presigned R2 GET URL** enforcing `ResponseContentType` and safe `ResponseContentDisposition` (`inline` or `attachment`).

### Three-Part Trust Model

1. **File Integrity (`Document.integrity`):** `unchecked` | `verified` | `mismatch` | `file-missing`. UI copy: `"Hash recorded at ingestion"` / `"File unchanged since upload"` / `"File differs from recorded hash"`.
2. **User Confirmation (`Asset.verified`):** `true` only after explicit confirmation on Verification Screen.
3. **Issuer Authenticity (`Document.authenticity`):** Defaults to `not-verified`; checks real external authorities (e.g., GST e-invoice IRN/signed QR) only in M9.

---

## 21. Authentication and Authorisation

### Authentication Flow Diagram

```mermaid
sequenceDiagram
  participant U as Browser / PWA
  participant AX as Axios (Single-Flight Refresh Lock)
  participant API as Express Auth + CSRF Guard
  participant DB as MongoDB Users
  participant MAIL as Nodemailer (Resend/SES)
  U->>API: POST /auth/register (name, email, password)
  API->>DB: Save User (bcryptjs cost 12, emailVerified: false, hashed verification token)
  API->>MAIL: Send 24h verification email (Day 1 Stage B!)
  API-->>U: 201 { user, accessToken (15m) } + Set-Cookie refreshToken
  U->>API: POST /auth/verify-email (token)
  API->>DB: Match tokenHash -> set emailVerified: true
  AX->>API: Protected call with expired accessToken -> 401 TOKEN_EXPIRED
  AX->>API: POST /auth/refresh (withCredentials + X-Requested-With + Origin check)
  API->>DB: Validate refresh tokenHash; if already rotated -> REVOKE ENTIRE familyId!
  API-->>AX: 200 { accessToken } + rotated refreshToken cookie
```

### Household Permissions Flow

```mermaid
flowchart TD
  REQ["Authenticated Request (req.user.id)"] --> MEM["Load WorkspaceMembership (workspaceId, userId, status = active)"]
  MEM -->|"None / Revoked"| E404["Return 404 NOT_FOUND (hide workspace existence)"]
  MEM --> ROLE{"Role permits action? (Owner/Admin/Editor/Viewer)"}
  ROLE -->|"No"| E403["Return 403 FORBIDDEN"]
  ROLE -->|"Yes"| PRIV{"Target Asset has visibility = private?"}
  PRIV -->|"No (shared)"| ALLOW["Execute scoped service query"]
  PRIV -->|"Yes"| OWN{"asset.createdByUserId === req.user.id?"}
  OWN -->|"Yes"| ALLOW
  OWN -->|"No"| E404_PRIV["Return 404 NOT_FOUND (even to Workspace Owner/Admin)"]
```

- **Cookie & CSRF Configuration:** Production uses same-root subdomains (`app.lifto...` + `api.lifto...`) with `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth`. Cross-origin staging falls back to `SameSite=None; Secure` + mandatory `Origin`/`Referer` allow-list + `X-Requested-With: lifto-spa` header check on `/auth/refresh` and `/auth/logout`.
- **Day-1 Stage B Transactional Email:** Nodemailer is wired in M4 for `verify-email`, `forgot-password`, and workspace invitations so no M4 endpoint is orphaned.

---

## 22. Offline / Local-First and Cloud Sync

### Stage A vs Stage B Sync Strategy

- **Stage A (Local-First):** Operates cleanly with a local `Workspace` (`clientId`, `type`, `currency`, `timezone`, `ownerUserId: null`) in Dexie—**no fake `userId`s are ever fabricated**.
- **Stage B (Cloud-First + Optional Offline Read Cache & Pending Write Outbox — No CRDTs):**
  - When online, `Api*Repository` writes directly to Express (`version` incremented per mutation).
  - Read queries cache in TanStack Query (persisted optionally to Dexie read-cache for offline viewing).
  - **Offline Write Queue (M4–M5):** If `navigator.onLine === false` or network timeout occurs while editing an existing cloud record or logging a service task, eligible small metadata mutations queue in a Dexie `pendingMutations` outbox carrying `baseVersion`. On reconnect, the outbox replays sequentially; if the server returns `409 VERSION_CONFLICT` (another household member edited the record meanwhile), the UI surfaces a clean **"Edited elsewhere — Keep mine / Use cloud"** diff modal instead of silently overwriting via CRDTs.
  - **Revoked Member Handling:** If `POST` replay returns `403`/`404` because the member was removed from the household, the outbox halts for that workspace, clears cached workspace data, and offers a local JSON export of unsynced drafts.

### Offline-to-Cloud Migration Flow (Resumable & Idempotent)

```mermaid
sequenceDiagram
  participant U as User
  participant FE as React App (Local Dexie)
  participant API as Express API
  U->>FE: Sign in / Register with Stage A local data present
  FE->>U: Prompt ZIP Backup first, then select "New Cloud Workspace" or "Merge into Existing"
  U->>FE: Confirm Migration
  FE->>API: POST /workspaces/:wid/sync/import/batch (properties, locations, assets, planned, purchases, coverages)
  API-->>FE: { created, skipped, failed[] } (server injects userId & workspaceId)
  FE->>FE: Mark imported metadata syncState = synced
  loop Each local Document (syncState != synced, parents before superseded children, concurrency 2)
    FE->>API: POST /workspaces/:wid/documents (originalBlob + previewBlob? + thumbnailBlob? + sha256s)
    API-->>FE: 201 Created / 200 Idempotent Skip (422 if hash mismatch)
    FE->>FE: Mark document syncState = synced
  end
  FE->>U: Summary + retry failed items + optional "Clear local copy"
```

---

## 23. Notifications and Automation

### Reminder Processing Diagram

```mermaid
flowchart TD
  CRON["External Scheduler -> POST /internal/reminders/run (X-Internal-Secret)"] --> SWEEP["Derive due items across active Workspaces using Workspace.timezone"]
  SWEEP --> CHK{"User prefs & channel enabled? (in-app / email / web-push)"}
  CHK -->|"In-app"| INAPP["Served dynamically on GET /reminders merged with ReminderLogs"]
  CHK -->|"Email / Push"| CLAIM["Atomic upsert on unique ReminderLogs key -> status = processing, attemptCount++"]
  CLAIM -->|"Already sent/dismissed/done/snoozed/processing"| SKIP["Skip (idempotent)"]
  CLAIM -->|"Claimed"| SEND["Send via Nodemailer (Resend/SES) or Web Push (VAPID)"]
  SEND -->|"250 OK / 201 Push"| SENT["Update status = sent, sentAt, providerMessageId"]
  SEND -->|"Transient Error"| FAIL{"attemptCount < 3?"}
  FAIL -->|"Yes"| RETRY["status = failed, nextRetryAt = now + backoff (1h, 6h)"]
  FAIL -->|"No"| DEAD["status = failed (exhausted); surface in-app fallback"]
  CLAIM -. "Process crash > 15m" .-> STALE["Stale lock monitor -> status = uncertain-delivery (never auto-double-send)"]
```

- **Supported Event Kinds:** `warranty-ending`, `return-window-ending`, `service-due`, `repair-followup`, `document-attention`, `household-task`.
- **Delivery Guarantee (Fixing Rev 3 Issue #9):** LIFTO provides **idempotent at-least-once / best-effort single-delivery** semantics. Unique indexes + atomic `processing` claims prevent duplicate parallel cron sends, while provider `Message-ID`s deduplicate downstream retries where supported. Because an application crash *between* SMTP `250 OK` and MongoDB `status = 'sent'` cannot be rolled back across SMTP, stale `processing` locks (>15 minutes) transition to `uncertain-delivery` rather than blindly re-sending emails.

---

## 24. Backup, Export and Migration

- **Versioned ZIP Format (`manifest.json` v4):**
  ```json
  { "app": "lifto", "schemaVersion": 4, "exportedAt": "2026-12-21T17:00:00.000Z", "workspace": { "clientId": "...", "name": "..." }, "counts": { "assets": 12, "documents": 10 }, "totalOriginalBytes": 18420100 }
  ```
  Followed by `workspace.json`, `properties.json`, `locations.json`, `assets.json`, `plannedPurchases.json`, `purchases.json`, `coverages.json`, `maintenancePlans.json`, `serviceLogs.json`, and `files/{documentClientId}/original` (+ optional `preview` / `thumb`).
- **Safe ZIP Extraction & Restore Rules:**
  1. **Quota Pre-Check:** Compare `manifest.totalOriginalBytes * 1.25` against `navigator.storage.estimate()` remaining space before writing.
  2. **Zip-Slip Defence:** Reject any ZIP entry path containing `..`, leading `/`, Windows drive letters, backslashes, or null bytes.
  3. **Zod Schema Validation:** Validate every JSON file against `shared/schemas/*RecordSchema` before touching IndexedDB.
  4. **Mandatory SHA-256 Verification:** Recompute SHA-256 on every extracted `files/{clientId}/original` and abort/quarantine mismatches against `documents.json` `sha256`.
  5. **Conflict Resolution:** Idempotent skip on matching `clientId` + `sha256`; prompt user (`Keep existing` vs `Restore copy`) if `clientId` collides with newer `updatedAt`.
- **Account & Workspace Portability:** Every user—including downgraded or cancelled accounts—retains permanent read and `GET /workspaces/:wid/export` ZIP download access.

---

## 25. Security and Privacy

| Vector | Control in LIFTO V1.0 |
| --- | --- |
| **Token Theft (XSS)** | Short-lived 15m access JWT in memory only; refresh token in `HttpOnly; Secure` cookie scoped to `Path=/api/v1/auth`; strict CSP blocking inline scripts & untrusted third-party scripts |
| **CSRF** | `SameSite=Lax` on same-root production subdomains + strict `Origin`/`Referer` allow-list + required `X-Requested-With: lifto-spa` on cookie auth routes |
| **Refresh Token Replay** | Rotating SHA-256-hashed tokens tracked by `familyId`; replaying any rotated token immediately revokes the entire `familyId` |
| **IDOR & Multi-Tenant Leakage** | Every service query mandates `workspaceId` verified from `WorkspaceMembership` + `Asset.visibility` private-owner checks; cross-tenant/private access returns `404` |
| **File Upload / Stored XSS** | Magic-byte validation on `original` AND independent image-only magic bytes on `preview`/`thumbnail`; explicit rejection of SVG (`image/svg+xml`) and HTML; `ResponseContentType` & `Content-Disposition` pinned on presigned R2 URLs |
| **NoSQL Injection & ReDoS** | Zod strips unknown keys and rejects `$`-prefixed or dotted keys; `q` search terms regex-escaped and capped at 100 chars |
| **AI Prompt Injection & Privacy** | OCR `rawText` isolated as untrusted input; explicit user consent required before cloud OCR/LLM calls; `rawText` deletable per document; paid zero-training API tiers only |
| **Sensitive Logging** | `pino` redacts `Authorization`, `Cookie`, `password`, tokens, and `rawText` |
| **Stage A Local Risks** | Plainly disclosed in Settings: unencrypted browser profile storage + WebKit 7-day Safari tab purge (mitigated via Home Screen PWA install + ZIP backups) |
| **Backup & DR** | Atlas automated daily snapshots on Flex/M10+; Cloudflare R2 object versioning enabled on production buckets; user-owned ZIP exports |

---

## 26. Subscription and Monetisation

### Competitive Pricing Benchmarks (Verified 2026)

Market comparables range from **\$0** (free caps: Itemtopia 20 items, Nest Egg Lite 25 items, Sortly 100 items) to **\$7.99–\$9.99/mo** for individual AI/receipt tools (Itemtopia \$7.99/mo, iMaintain.ai ~\$9/mo, Scanlily Pro \$9/mo, VaultlyKeep \$9.99/mo) and **\$59–\$149.99/year** for multi-property home binders (HomeZada \$59–\$149/yr, Dib Pro \$149.99/yr).

### Proposed LIFTO Tier Structure (Provisional Pending Final Margin Validation)

*Billing is modelled vendor-agnostically in `SubscriptionEntitlements` (supporting Razorpay/Stripe adapters for `INR` and `USD` pricing).*

| Entitlement | **Local Free (Stage A)** | **Cloud Starter (Free Account)** | **Cloud Individual** | **Household Plus** |
| --- | --- | --- | --- | --- |
| **Target Price (Indicative)** | **₹0 / \$0 forever** | **₹0 / \$0** | **~₹199/mo (₹1,999/yr) / \$4.99/mo (\$49/yr)** | **~₹449/mo (₹4,499/yr) / \$9.99/mo (\$99/yr)** |
| **Workspaces & Members** | 1 local device | 1 workspace, 1 member | 1 workspace, 1 member | Up to 3 workspaces, up to 6 members |
| **Properties** | Unlimited local | 1 property | 2 properties | Up to 5 properties |
| **Assets & Planned Items** | **Unlimited** (device quota) | **Unlimited** (no artificial 20-item wall) | Unlimited | Unlimited |
| **Cloud R2 Storage** | Local IndexedDB | 500 MB R2 | 10 GB R2 | 50 GB R2 |
| **Monthly AI / Cloud OCR Credits** | Local browser OCR free | 15 starter credits/mo | 200 credits/mo | 600 credits/mo + add-on packs |
| **Email & Push Reminders** | Local view only | In-app + auth emails | In-app + Email + Web Push | Shared household tasks + Email + Push |
| **Exports & Insurance PDFs** | Full ZIP export | Full ZIP + CSV export | Full ZIP + Insurance PDF reports | Full ZIP + Insurance PDFs + 10 QR Passports |

**Non-Punitive Downgrade & Cancellation Guarantee:**
1. Self-serve **one-click cancellation** in `/app/settings/billing` (never requires emailing support).
2. Cancelling or downgrading **never deletes** user records or files. If cloud R2 storage exceeds the lower tier’s allowance, the workspace enters `grace-readonly` for *new uploads* while retaining full read, download, and **complete ZIP export** access forever.

---

## 27. Hosting, Deployment and Cost Model

### Deployment Topology Diagram

```mermaid
flowchart LR
  GH["GitHub + Actions CI (lint, tsc, vitest/supertest, identity grep)"] --> CF["Cloudflare Pages (Static React SPA — Commercial Free)"]
  GH --> API_HOST["Always-On Node Host: Render Starter+ / Railway (Staging: Render Free)"]
  CF -->|"HTTPS + Same-Root Cookies + Bearer JWT"| API_HOST
  API_HOST --> DB[("MongoDB Atlas (Staging: M0; Prod: Flex / M10+)")]
  API_HOST --> R2[("Cloudflare R2 Private Bucket (Std $0.0185/GB-mo + IA $0.01/GB-mo from Jan 2027)")]
  API_HOST --> MAIL["Nodemailer -> Resend (Staging/Small) / Amazon SES (Prod)"]
  API_HOST --> OCR["Azure Document Intelligence / Textract"]
  API_HOST --> AI["OpenAI GPT API"]
  API_HOST --> MON["Sentry (Errors) + BetterStack/Uptime"]
```

### Verified Platform Terms & 2027 Updates (Checked 2026-12-21)

- **Frontend Static Hosting:** **Cloudflare Pages Free** permits commercial websites/SPAs with unlimited static bandwidth (500 builds/mo, 20,000 files, 25 MiB max asset; Self-Serve ToS bars bulk non-website file CDN). **Vercel Hobby** is explicitly restricted to non-commercial/personal use and must **not** be used for commercial LIFTO production.
- **API Compute:** **Render Free** spins down after 15 minutes idle (~1-min cold start, 750 workspace hours/mo, ephemeral filesystem) -> **Staging only**. Commercial production uses **Render Starter (\$7/mo)** or higher always-on Node containers.
- **MongoDB Atlas:** **M0 Free** (512 MB uncompressed + indexes, 100 ops/sec, 500 connections, pauses after 30 days inactivity, limited snapshots) -> **Dev/Staging only**. Production uses **Atlas Flex** (~\$8/mo base with 5 GB included, capped at \$30/mo) scaling to **Atlas M10** (~\$57–\$58/mo, 2 GB RAM, dedicated SLA & continuous backups).
- **Cloudflare R2 (January 2027 Pricing Update):** Free allowance remains **10 GB-month, 1M Class A, 10M Class B, zero egress fees**. From January 2027, **Standard storage increased ~23% from \$0.015 to \$0.0185/GB-month**, while **Infrequent Access (IA)** remains **\$0.01/GB-month** (\$0.01/GB retrieval, \$9.00/M Class A, \$0.90/M Class B, zero egress). LIFTO stores active recent invoices in Standard and can tier archived (>1-year untouched) original files to IA later.
- **Transactional Email:** **Resend Free** (3,000 emails/mo, 100/day) for Staging/Early Beta; **Amazon SES** (\$0.10 per 1,000 emails) or Resend Pro (\$20/mo) for Production.
- **Observability:** **Sentry Developer** free tier (5,000 errors/mo, 1 user) -> Team (\$29/mo) as team scales.

### Monthly Cost Scenarios (Estimates & Assumptions)

*Assumptions: avg 1.5 MB/document across original+derivatives; 3 cloud OCR/AI calls per active paid user/mo using `gpt-4o-mini` + Azure S0.*

| Scenario | Users / Storage | Static + API + DB | R2 + Email + AI/OCR + Monitoring | Estimated Monthly Total |
| --- | --- | --- | --- | --- |
| **Stage A / Staging** | Local / Dev team (<50 test users, <5 GB) | \$0 (CF Pages + Render Free + Atlas M0) | \$0 (R2 Free + Resend Free + Sentry Free + Azure F0) | **\$0 / mo** |
| **Small Commercial (Launch)** | ~1,000 MAU (150 paid), ~30 GB R2, ~1,500 AI/OCR docs/mo | ~\$15–\$37 (CF Pages \$0 + Render Starter \$7 + Atlas Flex \$8–\$30) | ~\$0.37 R2 + \$0–\$1 SES + ~\$15 Azure S0/GPT-4o-mini + \$0 Sentry | **~\$30 – \$55 / mo** |
| **Medium Growth** | ~10,000 MAU (1,500 paid), ~300 GB R2, ~15,000 AI/OCR docs/mo | ~\$83–\$110 (CF Pages \$0 + Render Pro \$25 + Atlas M10 \$58) | ~\$5.37 R2 + ~\$5 SES + ~\$150 OCR/LLM + \$29 Sentry | **~\$272 – \$300 / mo** |
| **Larger Scale** | ~50,000 MAU (7,500 paid), ~1.5 TB R2 (Std+IA mix) | ~\$250–\$400 (Scaled API replicas + Atlas M20/M30) | ~\$22 R2 + ~\$20 SES + ~\$750 OCR/LLM + \$89 Sentry | **~\$1,130 – \$1,280 / mo** |

---

## 28. Testing and Acceptance Criteria

### Deterministic 4-Dimension Health Truth Table (Fixing Rev 3 Misleading-Green Bug)

Evaluated in `shared/health/` against `today` in `Workspace.timezone` (**never** returns `green` when core verification, coverage, or document proof is missing unless explicitly exempted):

| Dimension | Deterministic States |
| --- | --- |
| **`warranty`** | `active` (`endDate > today + warrantyExpiringDays`) · `expiring-soon` (`today <= endDate <= today + warrantyExpiringDays`) · `expired` (`endDate < today`, **never red**) · `not-applicable` (`noWarrantyExpected === true` and no active warranty `Coverage`) · `unknown` (no warranty `Coverage` and `noWarrantyExpected === false`) |
| **`service`** | `not-applicable` (no active `MaintenancePlan`) · `ok` (`min(nextDueDate) > today + serviceDueSoonDays`) · `due-soon` (`today <= min(nextDueDate) <= today + serviceDueSoonDays`) · `overdue` (`min(nextDueDate) < today`) |
| **`integrity`** | `no-document` (`primaryDocumentId` absent & `noDocumentExpected === false`) · `not-applicable` (`noDocumentExpected === true` & no doc) · `unchecked` (local Stage A ingestion or unverified) · `verified` (hash re-check / upload verification passed) · `mismatch` · `file-missing` |
| **`returnWindow`** | Sub-check: `closing` if active `return-window` `Coverage` has `today <= endDate <= today + returnWindowAlertDays` |

**Overall `attention` Priority Resolver (First Matching Rule Wins):**

| Priority | Condition | `attention` | Label | Reason |
| --- | --- | --- | --- | --- |
| 1 | `integrity` in `['mismatch', 'file-missing']` | **`red`** | Action required | `"Document differs from recorded hash / missing"` |
| 2 | `service === 'overdue'` | **`red`** | Action required | `"Maintenance overdue by N days"` |
| 3 | `returnWindow === 'closing'` | **`red`** | Action required | `"Return window closes in N days"` |
| 4 | `verified === false` OR `ocrStatus === 'pending'` | **`grey`** | Pending / Unknown | `"Asset details awaiting confirmation"` |
| 5 | `warranty === 'unknown'` OR `integrity === 'no-document'` | **`grey`** | Pending / Unknown | `"Add warranty dates or invoice proof"` (Fixes Rev 3 misleading-green bug!) |
| 6 | Stage B cloud asset with `integrity === 'unchecked'` (never re-checked/server-verified) | **`yellow`** | Needs attention | `"Document integrity not yet server-verified"` |
| 7 | `warranty === 'expiring-soon'` OR `service === 'due-soon'` | **`yellow`** | Needs attention | `"Warranty ends in N days"` / `"Maintenance due in N days"` |
| 8 | Otherwise (`verified === true`, `integrity` in `['verified', 'unchecked'(Stage A), 'not-applicable']`, `warranty` in `['active', 'expired', 'not-applicable']`, `service` in `['ok', 'not-applicable']`) | **`green`** | Healthy | `"All records healthy"` (with neutral `"Warranty ended MMM YYYY"` line if expired) |

### Acceptance Tests (AT-01 to AT-32)

| ID | Test Scenario | Expected Verified Result |
| --- | --- | --- |
| AT-01..06 | Manual entry, OCR draft mandatory review, OCR/scanned-PDF manual fallback, SHA-256 on raw bytes, immutable `Document.extraction` | Original bytes untouched; `verified: true` only after Confirm; scanned PDF in Stage A routes cleanly to manual entry |
| AT-07..10 | Health rules: expired warranty, overdue service, unknown warranty/missing doc, non-colour accessibility | Expired warranty + valid doc -> `green` (never `red`); missing warranty OR missing doc -> `grey` (no misleading `green`); overdue -> `red` |
| AT-11..14 | Stage A persistence, ZIP export/restore + hash verification, `QuotaExceededError` rollback, zero academic wording | Corrupted ZIP entry or `..` zip-slip entry rejected; zero prohibited terms |
| AT-15..20 | `422 HASH_MISMATCH`, SVG reject, 5-min presigned R2 URL, cross-household `404`, `verify-integrity` mismatch, `QRPassport` `404` on revoke, duplicate reminder run idempotency | Strict tenant isolation; zero false authenticity claims; atomic `processing` claim |
| AT-21..25 | Multi-asset invoice unlink-before-delete, HEIC untouched bytes + `heic2any` preview, `YYYY-MM-DD` real calendar validation (`2026-02-30` rejected) + TZ stability, `rawText` search & delete, `/auth/refresh` CSRF + token family revocation | Shared invoice survives deleting 1 linked asset; invalid calendar dates rejected |
| AT-26 | **Two-phase R2 compensation (Rev 3 Issue #3)** | Simulated MongoDB failure after R2 `PutObject` deletes R2 object via compensation or `OutboxJob` reconciliation |
| AT-27 | **Independent preview/thumbnail validation** | Uploading a PDF or SVG in the `preview` slot of `POST /documents` is rejected with `415` |
| AT-28 | **Time-advancing health sweep** | Advancing clock across `warrantyExpiringDays` or `nextDueDate` updates `healthSnapshot` via `/internal/health/recompute` |
| AT-29 | **Private asset isolation in shared household** | Owner/Admin cannot view, search, or query via AI Assistant another member’s `visibility: 'private'` asset (`404` / excluded) |
| AT-30 | **Offline mutation conflict detection** | Editing same `Asset` offline with stale `version` triggers `409 VERSION_CONFLICT` and conflict UI rather than silent overwrite |
| AT-31 | **AI prompt injection & consent boundary** | Malicious prompt text inside invoice `rawText` cannot trigger mutations or leak private assets; unconsented workspaces block cloud AI |
| AT-32 | **Non-punitive downgrade & cancellation** | Cancelling paid plan preserves all data; over-quota workspace retains read + full ZIP export |

---

## 29. Implementation Roadmap (Milestones M1–M9)

| Milestone | Scope & Features | Collections / APIs / UI | Security & Tests | Est. Effort | Explicit Exclusions |
| --- | --- | --- | --- | --- | --- |
| **M1: Foundation & Local Household Inventory** | Monorepo TS, `shared/` schemas/health/dates/money, light/dark/system UI, Dexie v1, local Workspace/Property/Location, `Asset`, `PlannedPurchase`, `Purchase`, `Coverage` | Dexie local stores; Screens #1–2, #7, #10–15, #19–21, #24, #36 | `isValidCalendarDate`, completeness health unit tests, WCAG AA pass | 5–8 days | OCR, cloud auth, backend |
| **M2: Capture & Local Extraction** | Separate Camera/Upload inputs, Web Crypto SHA-256, `heic2any`, `pdf.js` text, Tesseract Worker, `InvoiceParser`, Verification Screen, line-item split | `documents` + `documentBlobs`; Screens #16–18, #22–23 | Raw-byte hashing before resize/decode; AT-01..06, AT-22 | 4–7 days | Cloud OCR, AI chat |
| **M3: Backup, Polish & M1 Gate** | Versioned ZIP export/import (`fflate`), quota & Safari 7-day ITP warnings, Global Search (`rawText`), `rawText` deletion, `/sample` preview | Local `BackupService`; Screens #30, #37 | Zip-slip & restore SHA-256 verification; AT-11..14, AT-21, AT-23..24 | 3–6 days | Stage B backend |
| **M4: Cloud Accounts, R2 & Migration** | Express TS monolith, Atlas, `Users`/`Workspaces`/`Assets`/`Purchases`/`Documents`/`Coverages`, Auth + Day-1 Nodemailer (`verify-email`, `forgot-password`), R2 Two-Phase upload + presigned URLs, resumable import, offline read cache/outbox | Full `/auth`, `/users`, `/assets`, `/documents`, `/sync` APIs; Screens #3–6, #37–38 | `bcryptjs` 12, `familyId` rotation, CSRF, magic-bytes, orphan sweeper; AT-15..17, AT-25..27, AT-30 | 9–14 days | Multi-member household UI, maintenance |
| **M5: Household Collaboration & Multi-Property** | `WorkspaceMemberships` (invite/roles/remove/transfer), private assets, multi-property switching, nested `Locations`, `locationHistory`, `PlannedPurchase` convert | `/workspaces/:wid/members`, `/properties`, `/locations`; Screens #8–12 | RBAC + private asset `404` tests; AT-29 | 5–8 days | Maintenance reminders, AI assistant |
| **M6: Lifecycle, Maintenance & Notifications** | `MaintenancePlans`, `ServiceLogs`, `TimelineEvents`, complete `AuditLogs`, `verify-integrity` UI, daily health sweep, `ReminderLogs` + Email + Web Push | `/maintenance-plans`, `/service-logs`, `/reminders`, `/internal/*`; Screens #25–29 | Idempotent atomic `processing` claim, stale lock handling; AT-08, AT-18, AT-20, AT-28 | 6–9 days | Cloud AI, QR passports |
| **M7: AI Assistant & Cloud OCR** | `ServerOcrProvider` (Azure primary, Textract alt), `LlmProvider` (OpenAI GPT primary, Gemini/Claude alt), `RetrievalService`, `AIUsageLedger`, consent UI | `/invoices/extract`, `/assistant/query`, `/ai/usage`; Screen #34 | Prompt-injection boundary, private-asset exclusion, credit caps; AT-31 | 5–8 days | Billing checkout, passports |
| **M8: Exports, Passports & Monetisation** | Insurance PDF/CSV reports, cloud streaming ZIP export, `QRPassports` + `/passport/:token`, `SubscriptionEntitlements` + 1-click cancel | `/reports`, `/export`, `/passport`, `/billing`; Screens #31–33, #35 | >=128-bit hashed QR tokens, allow-list leaks test, downgrade read-only; AT-19, AT-32 | 6–9 days | Recalls, GST issuer API |
| **M9: Recalls & Ecosystem Expansions** | Verified government safety recall alerts, GST e-invoice IRN/QR authenticity checks (`Document.authenticity`), buyer resale transfer flow, native mobile wrapper | Recall & authenticity adapters | Cryptographic/official source verification; never falsify authenticity | Per integration | — |

---

## 30. Risk Register

| ID | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R01 | Browser OCR inaccurate on phone glare/skew | High | High | Mandatory Verification screen, confidence marks, manual fallback, Stage B Azure OCR |
| R02 | Safari 7-day ITP tab storage purge | Medium | High | PWA Home Screen install guidance, `navigator.storage.persist()`, proactive ZIP backup prompts |
| R03 | R2 / MongoDB partial-write orphan files | Medium | Medium | Two-Phase `pending-upload` protocol + catch compensation + `OutboxJob` reconciliation |
| R04 | Cross-origin refresh cookie CSRF or failure | Medium | High | Production same-root subdomains (`SameSite=Lax`) + Origin/header CSRF guards |
| R05 | LLM hallucination or prompt injection via invoice text | Medium | High | Untrusted XML isolation, deterministic calculations in TS, read-only tools, citations, `AIUsageLedger` caps |
| R06 | Misleading `green` health or stale time-based health | Medium | High | Completeness gate in `shared/health` + daily workspace-TZ `/internal/health/recompute` |
| R07 | Hosting ToS violation or free-tier sleep (Vercel Hobby / Render Free / Atlas M0) | High | Medium | Commercial Cloudflare Pages + paid Render Starter & Atlas Flex/M10+ for production |
| R08 | Multi-member offline conflict or revoked member leak | Medium | High | `version` optimistic concurrency (`409` diff UI) + outbox halt on `403`/`404` |
| R09 | Email duplicate or lost send on worker crash | Low | Medium | Unique `ReminderLogs` index + `processing` claim + `uncertain-delivery` stale-lock flag |
| R10 | Non-product / academic references slipping into repo | Low | Medium | Automated CI grep gate blocking disallowed terms |

---

## 31. Architecture Decision Records

All 28 formal Architecture Decision Records (`ADR-001` through `ADR-028`)—including alternatives, rationale, consequences, and amendment conditions—are maintained in [LIFTO_ARCHITECTURE_DECISION_REGISTER.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_ARCHITECTURE_DECISION_REGISTER.md).

**Freeze Governance Rule:** Upon owner sign-off of Section 32, `LIFTO_FINAL_ARCHITECTURE_V1.md` and `LIFTO_ARCHITECTURE_DECISION_REGISTER.md` become the **frozen implementation baseline**. Subsequent architectural changes require a new numbered ADR with impact analysis, except urgent security fixes, legal compliance, or breaking third-party vendor changes.

---

## 32. Final Approval and Freeze Checklist

- [ ] Product identity (`LIFTO — Every Product Has a Story`), household scope, and zero-academic identity policy approved
- [ ] Complete Household (`Workspace` -> `Property` -> `Location` -> `Asset` / `PlannedPurchase` / `Purchase` / `Coverage` / `MaintenancePlan` / `ServiceLog`) model and RBAC matrix approved
- [ ] All 18 Revision 3.0 audit resolutions (completeness health gate, daily TZ sweep, Two-Phase R2 compensation, Day-1 Stage B Nodemailer, real calendar validation, unbounded `AuditLogs`, independent preview validation, TypeScript end-to-end) verified and accepted
- [ ] AI/GPT architecture (OpenAI primary behind `LlmProvider`, Azure Prebuilt Invoice primary behind `OcrProvider`, consent & credit budgets) approved
- [ ] Monetisation tiers, non-punitive downgrade, and hosting cost ladder (accounting for R2 Jan 2027 pricing & Vercel Hobby ToS) approved
- [ ] Milestones M1–M9 and acceptance criteria AT-01..AT-32 frozen for implementation

---

## 33. Source Register and Research Limitations

- **Workspace Inputs:** Revision 2 (`LIFTO — Product Architecture and System Design.md`), Revision 3 (`LIFTO_ARCHITECTURE_REVISION_3.md`), Revision 3 Audit (`LIFTO_REVISION_3_AUDIT_REPORT.md`). The external December 20, 2026 research report was not present in the workspace; all competitor and vendor claims were independently verified on **2026-12-21**.
- **Competitor Sources:** Official sites, pricing pages, and store/review listings for Itemtopia, Sortly, iMaintain.ai, HomeZada, Nest Egg, Scanlily, Dib, VaultlyKeep, Your Product Passport, Homer (`homer.co`), Encircle, and UnderMyRoof (full links in [LIFTO_COMPETITOR_RESEARCH_AND_UX_APPENDIX.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_COMPETITOR_RESEARCH_AND_UX_APPENDIX.md)).
- **Vendor & AI Documentation (Checked 2026-12-21):**
  - Cloudflare R2 Pricing & Jan 2027 Standard storage rate (\$0.0185/GB-mo) vs IA (\$0.01/GB-mo): `developers.cloudflare.com/r2/pricing/`
  - Cloudflare Pages Free commercial terms & limits; Vercel Hobby non-commercial Fair Use policy; Render Free 15-min spin-down & Starter \$7/mo
  - MongoDB Atlas M0, Flex (~\$8/mo base, \$30 cap), & M10 (~\$57–\$58/mo) documentation
  - Resend (3,000/mo free), Brevo (300/day free), Amazon SES (\$0.10/1k), Sentry Developer (5k errors/mo free)
  - OpenAI API pricing & ZDR/non-training policy; Google Gemini API pricing & paid CDPA vs free-tier training warning; Anthropic Claude API pricing & 30-day/ZDR retention; Azure Document Intelligence F0/S0 & AWS Textract `AnalyzeExpense`
  - MDN Storage API (`estimate()`, `persist()`) & WebKit 7-day script-writable storage policy; Tesseract.js, `pdfjs-dist`, `heic2any`
- **Limitations:** Authenticated screens inside paid competitor apps were not inspected; third-party API/cloud pricing and vendor terms should be re-verified immediately prior to commercial procurement.

---

## 34. Live Implementation & Integration Status Addendum (2026-12-22)

This addendum records implemented versus pending external verification status without altering frozen Sections 1–33:

- **Stage A (Local-First):** Implemented and verified (`@lifto/shared`, Dexie/IndexedDB repository, 4-state health engine, local OCR + HEIC derivatives, ZIP v4 export/restore with SHA-256 and zip-slip guards, responsive Light/Dark/System UI).
- **Stage B (Backend Modular Monolith & Cloud Frontend):** Implemented across all 19 Mongoose collections/partial indexes, Express `/api/v1` modules, JWT + `HttpOnly` refresh rotation + replay revocation + CSRF guard, Multer magic-byte upload & two-phase compensation, grounded retrieval + `OpenAiLlmProvider`, `S3R2StorageProvider` + dev `LocalDiskStorageProvider`, `NodemailerMailProvider`, `WebPushProvider` + `sw.js` push handling, and automated Vitest/Supertest real `MongoMemoryServer` integration tests.
- **MongoDB Atlas (`M0` Free, Live-Verified 2026-12-22):** Dedicated `LIFTO` project (`6b29830cd30ed19be0ed937c`) and `M0` Free cluster `lifto-dev` (`AWS` `AP_SOUTH_1`) configured with least-privilege database user (`readWrite` scoped to `lifto_dev` & `lifto_staging_verify`) and scoped workstation IP access. Verified all 19 collection indexes in `lifto_dev`, `verify:integrations` isolated read/write/delete in `lifto_staging_verify`, live `/api/v1/health` on `lifto_dev`, and two-boot backend restart persistence.
- **Strict ₹0 Storage Decision & Live Verification (2026-12-22):** **Cloudflare R2** is **Skipped — Payment Authorization Required** (rejected under strict ₹0 no-card/no-billing policy). `FilebaseStorageProvider` (`https://s3.filebase.io`, 5 GB no-card free tier, private bucket, SigV4 presigned URLs) guarded by `StorageUsageTracker` application hard stops (`4 GB` stored bytes, `4 GB/mo` download bytes, `80,000/mo` Class A, `800,000/mo` Class B) and `LocalDiskStorageProvider` fallback are **configured and live-verified** (`verify:integrations` + live HTTP upload, SHA-256 verification, `403` unsigned access block, presigned download, deletion, and LocalDisk fallback).
- **Pending Live Cloud Authorization:** Live external verification against **OpenAI API**, **Resend/SMTP**, optional **Azure Document Intelligence** / **VAPID**, and Render/Cloudflare Pages hosting remains **Awaiting Authorization** in [LIFTO_INTEGRATION_ACCESS_REGISTER.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_INTEGRATION_ACCESS_REGISTER.md).
- **Production SaaS Auth, Google OIDC Sign-In, Onboarding, Verified Email & ₹0 AI Fallback (Updated 2026-12-22):** Public routes redirect unauthenticated users to `/auth?redirect=...` (`ProtectedRouteGate`), enforce email verification (`requireVerifiedEmail` / `requireWorkspaceRole`) for email/password accounts before accessing workspaces, provide live server-verified Sign in with Google (`openid`, `email`, `profile` scopes only via `OfficialGoogleTokenVerifier` + `GOOGLE_CLIENT_ID` in `backend/.env` for `LIFTO Web App` / `http://localhost:5173`), coalesce concurrent boot/StrictMode `/auth/refresh` requests (`refreshSessionSingleFlight`), enforce first-time empty-workspace onboarding (`/onboarding`, `POST /api/v1/auth/onboarding`), restrict Local-First mode to explicit dev builds (`import.meta.env.DEV && VITE_ENABLE_LOCAL_MODE === 'true'`), lock down `/api/v1/health` (detailed integration state moved behind auth at `GET /api/v1/system/capabilities`), enforce strict allow-list updates and workspace document reference checks, harden `seed.ts` against production execution, and serve a deterministic ₹0 workspace summary (`GET /workspaces/:wid/assistant/summary`) alongside optional `OllamaLlmProvider` without paid LLM billing.
- **Hosted ₹0 Presentation/Demo Deployment (Live-Verified 2026-12-22):** Same-origin Render **Free (`$0/mo`)** web service (`lifto-app`, `https://lifto-app.onrender.com`) builds `@lifto/shared`, `frontend/dist` (`VITE_API_URL=/api/v1`), and `@lifto/backend` with Express serving static assets + SPA fallback (preserving JSON `404` on `/api/v1/*`) and Google/Filebase/Tesseract CSP & COOP headers. Render Oregon outbound CIDR ranges (`74.220.48.0/24`, `74.220.56.0/24`) are allowlisted in MongoDB Atlas (`lifto_dev`), `https://lifto-app.onrender.com` is authorized in Google Cloud Console (`Testing` mode, `openid`/`email`/`profile` scopes only), unbacked production email signup returns `503 EMAIL_SIGNUP_UNAVAILABLE`, and browser-side Tesseract/PDF.js runs before upload when Azure OCR is unconfigured. Hosted `/api/v1/health`, Google Sign-In, PNG invoice extraction -> Filebase `s3.filebase.io` upload/retrieval, workspace isolation, session reload restoration, and post-restart Atlas persistence passed end-to-end.
- **Version Control & CI Baseline (Verified 2026-12-22):** Hosted in private GitHub repository `https://github.com/jaibaranwal/lifto` (default branch `main`, initial baseline commit `d9076cd3bd84571f66ba2741f73d3b49027babe8`, `129` files; CI shared-build fix commit `57db6e63d23a60063cdf046455ac21f803031b34`). GitHub Actions workflow `.github/workflows/ci.yml` succeeded on Run `50882615333`, and isolated fresh-clone verification passed cleanly with `.env` and secrets excluded via `.gitignore`. All changes follow regular non-force small commits pushed to `main` with strict `.gitignore` secret protection.
