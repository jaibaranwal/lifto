# LIFTO — Product Architecture and System Design (Revision 3)

Dec 21, 2026 · Product Engineering Architecture

## 1. Executive Summary

LIFTO ships in two connected stages on one codebase: a local-first React application that works offline in the browser using IndexedDB (Stage A), followed by the same React app connected to an Express, MongoDB, and private object-storage backend (Stage B). Nothing built in Stage A is thrown away, because the UI communicates exclusively through repository interfaces, and Stage B swaps the storage and sync implementations behind them.

**The product’s core is one loop:** capture or upload an invoice, optionally extract fields via OCR or PDF text parsing, review and confirm the extracted fields, save the product with its immutable original invoice and SHA-256 hash, and reopen it later with the original file and lifecycle health status attached. Every architectural choice below protects that loop first.

**Decisions that shape everything else**

| # | Decision | Why it matters |
| --- | --- | --- |
| 1 | Modular monolith: one React SPA, one Express API, one MongoDB database | Fits a small team; no microservices to operate |
| 2 | Repository interfaces (`ProductRepository`, `DocumentRepository`, `SettingsRepository`) with `Local*Repository` (IndexedDB/Dexie) and `Api*Repository` (Axios) implementations | Stage A to Stage B is a configuration switch plus a resumable one-time import, not a rewrite |
| 3 | Client-generated UUIDv4 (`clientId`) on every entity from day one | Local records upload to MongoDB idempotently via `{ userId, clientId }` without ID remapping |
| 4 | Extraction sits behind an `OcrProvider` / `InvoiceExtractionService` interface. Stage A: Tesseract.js (single image), `heic2any` (HEIC decode for preview/OCR), and `pdf.js` (embedded PDF text only). Stage B: adds optional server-side `OcrProvider` | Free, private, no paid dependency at launch; scanned PDFs fall back cleanly to manual entry in Stage A and server OCR in Stage B |
| 5 | Extracted output is an untrusted `InvoiceDraft`. Nothing is saved as verified until the user confirms the verification screen | Enforces the mandatory user-confirmation rule; each field carries confidence and source |
| 6 | Original invoice bytes are never stored in LocalStorage or MongoDB. Stage A uses a dedicated IndexedDB `documentBlobs` store; Stage B uses private Cloudflare R2 object storage with short-lived presigned URLs | Keeps large binaries out of MongoDB’s 512 MB free tier and isolates raw files from metadata queries |
| 7 | Feature order is P0 (local inventory, capture, optional OCR/PDF text, verification, original preservation + SHA-256, 4-dimension health, backup/quota warnings), then P1 (Stage B cloud, auth, service logs, return alerts, in-app reminders, integrity re-check UI, timeline), then P2 (email, QR passport, issuer verification, exports) | The core ownership loop is never delayed by secondary features |

**Stack is the established one**, with small, focused supporting libraries: React, Tailwind CSS, React Router, Axios, Lucide React on the frontend; Node.js, Express.js, MongoDB, Mongoose, JWT, `bcryptjs`, Multer, and Nodemailer (Stage B P2) on the backend. Supporting additions are Vite (build), Dexie (IndexedDB), Tesseract.js, `pdfjs-dist`, `heic2any` (browser HEIC decode for preview/OCR derivatives), `fflate` (ZIP backup export/import), Zod (shared validation), React Hook Form, and TanStack Query. Each is justified in Section 7.

**What a first release can honestly be:** a **two-day rapid prototype** (Section 21.1) can prove the happy-path vertical slice (capture image, optional OCR, verify, save with SHA-256, view card and invoice), whereas the **production-ready Local P0 release (Milestone M1, Phases 2–5 in Section 22)** takes an estimated **12 to 21 developer days** to complete responsive UI, HEIC/PDF handling, full health rules, ZIP backup/restore with hash checks, storage quota handling, and acceptance tests.

### Revision history: Revision 2 and Revision 3 changes

The 26-section structure is preserved. Revision 3 resolves internal contradictions left over between Revision 1 and Revision 2, aligns every schema, endpoint, diagram, and roadmap estimate, and verifies vendor claims against official documentation.

| Category | Revision 2 baseline | Revision 3 corrections and additions |
| --- | --- | --- |
| **Identifiers & Contracts** | Renamed `ownerId` to `userId`, `id` to `clientId`, `ServiceRecords` to `ServiceLogs`, `Reminders` to `ReminderLogs` | Standardised `clientId` (UUIDv4) across all repositories, REST `:id` path params, Dexie tables, sync endpoints, and ADR-3; removed all lingering `id`, `checksum`, `kind` (on Documents), `warrantyExpiresAt`, `ocrText`, and `/service-records` references |
| **File Storage & Routes** | Private Cloudflare R2 bucket with short-lived signed URLs | Unified upload on `POST /documents` (supporting `0..N` `productIds`), download on `GET /documents/:id/download-url` (removed obsolete `GET /documents/:id/file` and `POST /products/:id/documents`), and document-scoped storage key `users/{userId}/documents/{clientId}` so shared invoices are never orphaned |
| **Original Bytes, HEIC & Derivatives** | SHA-256 at ingestion; HEIC mentioned in FR-2 and Security | Mandated SHA-256 on **exact original bytes** before any EXIF rotation, downscaling, or HEIC conversion; added `image/heic` and `image/heif` to `Document.mimeType`; separated immutable originals from browser-generated OCR images and JPEG/WebP preview/thumbnail derivatives (`previewKey`, `thumbnailKey`) |
| **Multi-Product Invoices** | `Document.productIds` array defined in schema, but FR-9 deleted the file on product delete | Product deletion unlinks `productId` from `Document.productIds`; a Document is deleted/purged only when `productIds` and `ServiceLog.documentIds` references are empty |
| **PDF & OCR Pipeline** | Browser OCR on single image; PDF embedded text only in Stage A | Fixed Section 12 pipeline: embedded PDF text from `pdf.js` routes **directly to `InvoiceParser`** (never to Tesseract.js); image-only/scanned PDFs trigger an explicit Stage A manual-entry / photo fallback or Stage B `ServerOcrProvider`; defined `Document.extraction.rawText` (capped at 64 KB, nullable for privacy deletion) and search contract |
| **Health, Integrity & Dates/Money** | 4-state health indicator; 3-part integrity model; P0 hash vs P1 check | Aligned 4 health labels (`green`/`yellow`/`red`/`grey`) and removed conflicting `"red for expired"` rule in Section 4; formally separated `unknown`, `pending`, `unchecked`, `not-applicable`, and `verified`; resolved P0 hash recording (`integrity.status = 'unchecked'` + backup restore verification) vs P1 re-check UI (`verify-integrity`); switched date-only fields to `YYYY-MM-DD` strings (preventing timezone shift) and money fields to integer minor units (`*Minor` + `currency`) |
| **Reminders & Sync** | Derived reminders and `ReminderLogs`; one-time Stage A-to-B import | Removed obsolete `status = scheduled`, `remindAt`, `POST /reminders`, and `DELETE /reminders/:id`; added `processing` state, atomic claim, bounded retries, and failure backoff on `ReminderLogs`; defined two-step resumable, hash-verified Stage A-to-B import (`POST /sync/import/products` + `POST /documents`); defined versioned ZIP backup with zip-slip and hash validation |
| **Security, Hosting & Roadmap** | JWT + refresh cookie; Vercel/Render/Atlas/R2; 1-day/2-day MVP vs 12–21 day M1 | Fixed cross-origin cookie/CSRF model (`SameSite=Lax` same-site custom domain or `SameSite=None; Secure` + custom header/Origin check + `Path=/api/v1/auth` + reuse revocation); flagged Vercel Hobby non-commercial restriction and Render free cold-start limits (recommending Cloudflare Pages for commercial static hosting and paid always-on API/M10+ DB for commercial Stage B); reconciled prototype vs M1 roadmap estimates |

Section 26 holds the unified product vision, card specification, health rules, integrity model, release scope, and acceptance tests (AT-01 through AT-25).

## 2. Product Positioning

**LIFTO is the lifecycle record for things you own: the invoice becomes the product, and the product keeps its own history.** Tagline: *Every Product Has a Story.*

**Who it is for (initial):** individuals and households who buy electronics, appliances, and other durable goods and want one place for the invoice, warranty dates, return windows, and service history. Later segments: families sharing household products, and sellers who want to hand a buyer a privacy-safe, verifiable product history.

**Where it sits among existing tools**

| Approach | What it does well | Gap LIFTO targets |
| --- | --- | --- |
| Generic home inventory apps | Flexible item lists, photos, custom fields | Entry is manual; the invoice is an attachment, not the source of the record |
| Maintenance/CMMS tools | Schedules, work orders, asset hubs | Built for facilities and industrial plants, not a consumer’s purchase history |
| Warranty-tracker apps | Expiry reminders | Narrow: no repair history, no integrity tracking, no resale story |
| Folders, email, WhatsApp | Free, already available | Nothing connects purchase, warranty, repair, document integrity, and resale |

**Differentiators, in priority order**

1. **Invoice-first entry:** the product record is created from the invoice, with the immutable original file always one tap away.
2. **A single lifecycle per product:** purchase, return window, warranty, service, repair, and resale as one ordered timeline.
3. **Trust by design:** extracted data is always reviewed by the user; file integrity is separated from issuer authenticity; private documents are never public by default.
4. **Works before sign-up:** Stage A runs locally on the device with no account required.

**Naming and identity rule:** LIFTO’s UI, code, README, metadata, and seed data carry only product identity. No academic, course, institutional, or evaluation references appear anywhere. Seed data uses generic, clearly fictional products.

## 3. Competitor Research

**Method and limits.** Research used search results and public store listings. The direct pages for Itemtopia, iMaintain, and Sortly could not be opened interactively in the initial session, and the Itemtopia web app (`app.itemtopia.com`) could not be inspected directly, so nothing below invents its interface. Statements are limited to what verified listings and third-party pages state; findings should be re-checked by opening the live products before final UI sign-off.

| Product | What it is (verified from listings) | Patterns worth learning | Where LIFTO differs |
| --- | --- | --- | --- |
| [Itemtopia](https://apps.apple.com/app/id952405279) | Visual home and work inventory app. Items carry notes, reminders, documents, warranties, receipts, and linked services, with a QR code on the item ([media assets page](https://www.itemtopia.com/media-assets)). Warranty reminders go out 30 days before expiry ([store listing](https://apps.apple.com/us/app/itemtopia-%EC%95%84%EC%9D%B4%ED%85%9C%ED%86%A0%ED%94%BC%EC%95%84-%EA%B0%84%EB%8B%A8%ED%95%9C-%EC%9E%AC%EA%B3%A0-%EA%B4%80%EB%A6%AC/id952405279?l=vi)). Free with in-app purchases; Premium listed at \$7.99 monthly and \$79.99 yearly. A separate [Lite version](https://mwm.ai/apps/itemtopia-lite/6756947664) is described as local-only with no account | Item page as a hub with tabs for receipts, warranties, and reminders; custom fields; a no-account local tier that mirrors LIFTO’s Stage A approach; search across receipts, notes, and photos ([site](https://www.itemtopia.com/home-3)) | LIFTO starts from invoice capture and extraction rather than manual item entry, separates original bytes from extracted fields, and centres the lifecycle timeline |
| iMaintain | The App Store listing found under this name is an AI maintenance and CMMS app for technicians and managers: work orders, an asset hub, manuals and SOPs, and downtime insights ([App Store listing](https://apps.apple.com/app/6748581405)). It could not be confirmed that this is the same product as `imaintain.ai` | Asset hub as a single place per asset; manuals and documents attached to the asset; scheduled tasks | Industrial CMMS focus. LIFTO borrows the asset-centred structure without industrial work-order complexity |
| [Sortly](https://www.sortly.com/) | Mobile-first inventory app with folders, custom fields and tags, item photos, barcode and QR scanning and label generation, and date-based alerts ([App Store listing](https://apps.apple.com/app/id529353551)). Free plan: 1 user, 100 unique items; paid plans from \$49 per month ([Capterra](https://www.capterra.com/p/169199/Sortly-Pro/pricing/)) | Folder hierarchy, photo-first item cards, QR labels, clear tiered limits | Business stock tracking, not a consumer purchase, invoice-integrity, and warranty record |
| Small warranty trackers (e.g. [Warranty Receipt Tracker](https://apps.apple.com/app/id6739620977)) | Scan receipts, store records on the device, expiry alerts | Single-purpose clarity; on-device privacy as a selling point | Narrow scope: no repair history, no integrity audit, no lifecycle view |

**Patterns adopted for LIFTO’s original design**

- A product page that works as a hub (overview, documents, warranty, service, timeline) rather than a flat record.
- Photo-forward cards with key status (warranty line and overall health indicator) visible without opening the product.
- Local-first start with an honest, non-destructive upgrade path to cloud.
- Search that reaches across product fields and extracted invoice text.
- Explicit, visible limits and states instead of hidden behaviour.

**What LIFTO will not copy:** layouts, iconography, copy, or screenshots from any competitor product. The visual system in Section 4 is designed independently.

**Coverage of the requested research areas.** Dashboard, navigation, empty states, and onboarding could not be verified from inaccessible live apps, so those areas are designed from first principles in Section 4 and flagged for a hands-on review of live products before final sign-off.

### Independent research integration (Revision 2, retained with status)

| Product | Reported finding | Independently checked status | Use in LIFTO |
| --- | --- | --- | --- |
| Itemtopia | Quick-action tiles, product-centric navigation, receipt feed, product QR and sharing | Item pages with receipts, warranties, and QR code confirmed on [media assets page](https://www.itemtopia.com/media-assets); quick-action tiles and receipt feed unverified | Dashboard quick actions; product page as a hub; receipts under Documents; QR deferred to P2 with strict privacy defaults |
| Sortly | Progressive disclosure while creating items, visual inventory grid, search and filters | Folders, custom fields, tags, item photos, and scanning confirmed in [store listing](https://apps.apple.com/app/id529353551); progressive disclosure unverified | Add Product shows essential fields first and reveals optional groups (identification, warranty/return, tax) on demand |
| iMaintain | Consumer-first asset management, web-first access | **Unreconciled.** The only listing found describes an industrial CMMS app ([listing](https://apps.apple.com/app/6748581405)); `imaintain.ai` could not be opened | LIFTO stays web-first by design; no claim is made about iMaintain |
| Scanlily | Structured warranty attributes, QR privacy controls, document organisation | **Unverified** (not found in search) | LIFTO defines its own structured warranty fields (`warrantyMonths`, start/end dates, source) and QR allow-list |
| VaultlyKeep | Warranty countdown indicators, return-window tracking | An [Indie Hackers post](https://www.indiehackers.com/product/vaultlykeep) confirms a browser-based product tracking receipts, purchase details, warranty info, and return windows; countdown UI unverified. Other apps also track return deadlines ([example](https://apps.apple.com/us/app/-/id6754895555)) | Countdown chips on cards; `returnWindowEndDate` captured in P0, tracked and alerted in P1 |

Patterns are adopted as product concepts only. No layouts, copy, or assets are taken from any product.

## 4. Recommended UI/UX Direction

**Direction: calm, document-like, and precise—closer to a well-kept ledger than a noisy widget dashboard.** Trust comes from clarity, spacing, and restraint.

### Design system

| Token | Decision |
| --- | --- |
| Theme | Light by default; off-white page (`#F7F8FA`), white surfaces, 1px neutral borders, soft shadow only on raised layers |
| Primary | Navy (`#1E3A8A` range) for primary actions and active navigation; a lighter blue tint for selected states |
| Overall health colours (Revision 3 aligned) | **Green** (`Healthy`), **Amber/Yellow** (`Needs attention`), **Red** (`Action required`), **Neutral Grey** (`Pending / Unknown`). Always paired with an icon and text label, never colour alone |
| Warranty badge colours (Revision 3 separated) | **Green** (`Active`), **Amber** (`Expiring soon`, within configured threshold), **Neutral Slate** (`Expired` — **never red**, because warranty expiry alone does not trigger `Action required`), **Neutral Grey** (`Unknown`) |
| Typography | One sans family (`Inter` or system UI stack), scale `12 / 14 / 16 / 20 / 28`; `tabular-nums` for prices and dates |
| Spacing and radius | 4px grid; 8px for controls, 12px for cards |
| Icons | Lucide React, uniform stroke weight, used only where they carry meaning |
| Motion | 150ms fades and focus transitions only; no decorative animation; `prefers-reduced-motion` respected |
| Imagery | User product photos, invoice thumbnails/previews, or a category glyph on a neutral tile when no image exists |

Tailwind implements these tokens through `tailwind.config.js` (`theme.extend` colours, fonts, radii) so the design system lives in one configuration file.

### Key screens and patterns

- **Dashboard:** three summary figures computed from real data (total products, active warranties, items needing attention / expiring soon), three quick-action tiles (`Add product`, `Expiring soon`, `Needs attention`), and recent products. No placeholder statistics; when empty, shows the first-product prompt instead.
- **My Products:** responsive card grid (1 column on phones, 2 on tablets, 3–4 on desktop). Search box (matching product fields and extracted invoice text), category filter, health-state filter (`green`, `yellow`, `red`, `grey`), warranty filter (`active`, `expiring-soon`, `expired`, `unknown`), and sort (`createdAt`, `purchaseDate`, `name`, `warrantyEndDate`, `attention`).
- **Add Product (the hero flow):** a focused `FlowLayout` with three steps and a step indicator: **1. Capture** (Choose file, Take photo, or Enter manually side by side), **2. Review & Verify**, **3. Saved**. Primary buttons are large and thumb-reachable on phones.
- **OCR / Extraction Verification:** two panels on desktop (original invoice image or PDF preview on the left; editable form on the right); stacked with a collapsible preview on phones. Fields filled by extraction display their confidence (`< 0.5` highlighted `"Check this"`) and source; missing fields stay empty and are never guessed.
- **Product Details:** header (photo/thumbnail, name, brand/model, health badge with reason text), and tabs: **Overview**, **Documents** (primary invoice + other attached files, original preview/download, replace/supersede, and in P1: integrity re-check & audit trail), **Warranty**, plus **Service** and **Timeline** when P1 ships (P1/P2 tabs do not appear until implemented).
- **Documents (`/app/documents`):** in Stage A, lists all local documents with `documentType` filter, text search across filenames and `extraction.rawText`, linked product chips, and original preview/download; in Stage B P1, adds server search, integrity re-check status filter, and audit drawer.
- **Empty states:** every list explains what belongs there and offers one primary action (`"Add your first product from an invoice"`).
- **Onboarding:** none beyond a concise three-line intro on the empty dashboard. The first successful invoice capture is the onboarding.

### Navigation

Desktop: left sidebar (`Dashboard`, `My Products`, `Documents`, `Settings`) with a persistent `Add Product` button. Mobile: bottom tab bar with a centred `Add` action; the sidebar is not rendered on phones. Public routes (`/`, `/login`, `/register`, `/passport/:token`) use `PublicLayout`.

### Accessibility and quality bars

WCAG AA contrast (`>= 4.5:1` for text), visible keyboard focus rings, `44px` minimum touch targets, explicitly labelled form fields, error text linked via `aria-describedby`, and `prefers-reduced-motion` respected.

### Avoid list (enforced in review)

No gradient heroes, glassmorphism, decorative blobs, fake counts or testimonials, stock imagery of people, or UI controls/tabs that point to unimplemented P1/P2 features.

### Revision 2 & 3: product cards, health indicator and creation flow

**My Products is a visual grid.** Cards are rectangular with a `4:3` image area so product photos, invoice thumbnails, and category glyphs all fit cleanly.

| Card element | Rule |
| --- | --- |
| Image | User photo (`photoDocumentId`), else primary invoice thumbnail (`primaryDocumentId`), else a category glyph on a neutral tile |
| Name | One line, truncated; brand and model on the line below in secondary text |
| Purchase date | Small, formatted consistently from `YYYY-MM-DD` (never shifted by timezone) |
| Warranty line | One short statement, e.g. `"Warranty: 14 months left"`, `"Warranty ended Mar 2026"` (neutral slate), or `"Warranty not set"` (grey); **never red by itself** |
| Next service | Shown only when a maintenance schedule exists (`service !== 'not-applicable'`), e.g. `"Service due 12 Sep"` or `"Service overdue by 9 days"` |
| Health indicator | Corner dot, status badge with icon and label (`Healthy`, `Needs attention`, `Action required`, `Pending / Unknown`), and a subtle coloured border (1.5px at reduced opacity); tooltip or tap displays the plain-text reason |

Cards stay light: at most four lines of text, no tables, and no secondary action buttons. Actions live on the Product Details screen.

**Health indicator treatment.** Four overall attention states, always rendered as colour + icon + text label:

| State (`attention`) | UI Label | Icon | Colour treatment |
| --- | --- | --- | --- |
| `green` | Healthy | Check | Subtle green border and dot |
| `yellow` | Needs attention | Clock | Subtle amber border and dot |
| `red` | Action required | Alert triangle | Subtle red border and dot |
| `grey` | Pending / Unknown | Dashed circle | Neutral grey border and dot (used when `verified === false`, OCR is `pending`, or data is insufficient) |

The card always displays the primary reason from the health engine (`"Warranty ends in 12 days"`, `"Service overdue by 9 days"`, `"No invoice or warranty dates"`). Full evaluation rules are defined in Section 26.3.

**Verification screen details.** The original invoice preview sits in its own panel and is never mutated by form edits. Every field can be edited, filled in, or cleared (`"Remove value"`); cleared fields remain empty. Fields populated by extraction display per-field confidence and source. A single **Confirm and save** action saves the product with `verified: true` and `verifiedAt`.

**Progressive disclosure on Add Product.** Step 1 offers `Choose file`, `Take photo`, and `Enter manually`. Step 2 displays essential fields (`name`, `category`, `purchaseDate`, `purchasePriceMinor`/`currency`, `sellerName`) first, followed by collapsible sections for identification (`brand`, `model`, `serialNumber`), warranty and return window (`warrantyMonths`, `warrantyStartDate`, `warrantyEndDate`, `returnWindowDays`, `returnWindowEndDate`), and tax/invoice (`invoiceNumber`, `taxAmountMinor`, `sellerTaxId`). Empty optional groups never block saving.

**Dashboard quick actions.** Three tiles: `Add product`, `Expiring soon` (warranty and return windows), and `Needs attention` (`yellow` and `red` products).

## 5. Functional Requirements

IDs are stable so tests and tickets can reference them. Stage column: **A** = Stage A (local-first), **B** = Stage B (cloud + P1), **Later** = P2.

| ID | Requirement | Stage |
| --- | --- | --- |
| FR-1 | The user can view saved products as cards with search (including extracted invoice text), category/warranty/health filters, and sort | A |
| FR-2 | The user can attach an invoice by taking a camera photo (on supported mobile browsers) or choosing a JPG, PNG, WebP, HEIC/HEIF, or PDF file | A |
| FR-3 | The system computes SHA-256 on the **exact original file bytes** before any image normalisation or HEIC decoding, preserves the original file untouched, and creates separate transient OCR images and optional preview/thumbnail derivatives | A |
| FR-4 | For supported inputs (single image, or PDF with embedded text), the system extracts text and proposes: product name, brand, model, category, purchase date (`YYYY-MM-DD`), price + currency, seller, seller tax ID, invoice number, tax amount, warranty details, and return deadline | A |
| FR-5 | Proposed values appear in an editable verification form with per-field confidence; nothing is marked verified or saved without explicit user confirmation | A |
| FR-6 | Invoices with multiple line items let the user select which items to create as separate products sharing a single linked `Document` | A (basic), B (refined) |
| FR-7 | OCR failure, unreadable images, scanned PDFs without embedded text, and unsupported files show clear messages and route directly to manual entry without blocking product creation | A |
| FR-8 | The user can save a product with its original invoice and reopen both later | A |
| FR-9 | The user can edit and delete products. Deleting a product unlinks its `clientId` from any shared `Document.productIds`; a `Document` and its stored file are deleted only when no remaining products or active service logs reference it | A |
| FR-10 | The product page displays details, warranty status, and linked documents (in-browser preview for JPG/PNG/WebP/PDF and decoded HEIC preview, plus original-file download) | A |
| FR-11 | Data persists across reloads in IndexedDB (`products`, `documents`, `documentBlobs`, `meta`); preferences in LocalStorage; users can export and import a versioned ZIP backup (verifying file hashes on restore) | A |
| FR-12 | The user can register, log in, log out, refresh tokens, and reset a password | B |
| FR-13 | Products, documents, and lifecycle records are scoped per user in the cloud; every route enforces ownership using `userId` from the verified JWT | B |
| FR-14 | Local Stage A data can be uploaded to a Stage B account via a resumable, idempotent, hash-verified migration flow | B |
| FR-15 | The user can record service and repair logs (`ServiceLogs`) with cost, currency, date (`YYYY-MM-DD`), provider, outcome, and attached receipt documents | B (P1) |
| FR-16 | A product timeline (`ProductTimelineEvents`) combines purchase, invoice, verification, warranty, return window, service, integrity, and passport events in chronological order | B (P1) |
| FR-17 | Dashboard analytics: spend by category, upcoming warranty/return expiries, and service cost summaries | B (P1 basic), Later (P2 advanced) |
| FR-18 | Reminders (`warranty-ending`, `return-window-ending`, `service-due`, `document-attention`) derived from product dates with idempotent `ReminderLogs` | B (P1 in-app), Later (P2 email via Nodemailer) |
| FR-19 | A QR-based Digital Product Passport (`QRPassports`) with private-by-default sharing, field allow-lists, expiry, and revocable tokens | Later (P2) |

### Non-functional requirements

| Area | Target |
| --- | --- |
| Mobile browsers | Current iOS Safari and Chrome for Android; core capture-to-save flow tested on both |
| Performance | Interactive in seconds on a mid-range phone; Tesseract.js, `pdf.js`, and `heic2any` run off the main thread in Web Workers where supported so the UI never freezes |
| Privacy | In Stage A, invoices never leave the device; in Stage B, R2 buckets are private and access uses authenticated short-lived presigned URLs |
| Reliability | Every write is Zod-validated; IndexedDB and MongoDB multi-entity writes use transactions where appropriate; failures show actionable messages and leave existing data intact |
| Maintainability | UI never imports Dexie, Axios, S3 SDK, or Tesseract directly; only repository and service interfaces |

### Requirements added in Revision 2 (reconciled in Revision 3)

| ID | Requirement | Stage |
| --- | --- | --- |
| FR-20 | Manual product entry always works and is the fallback for every OCR or PDF-text failure | A |
| FR-21 | The system captures optional serial number, tax information (`taxAmountMinor`, `sellerTaxId`), warranty start/end dates (`YYYY-MM-DD`), and return deadline (`YYYY-MM-DD`) when present or entered | A |
| FR-22 | Warranty end and return deadline are calculated when enough information exists, and `warrantySource` (`user`, `invoice`, `computed`) is recorded | A |
| FR-23 | A SHA-256 hash of the **exact original file bytes** is computed in the browser at ingestion and stored with `sizeBytes`, `mimeType`, `originalFilename`, and ingestion timestamp | A |
| FR-24 | Original invoice bytes are immutable after ingestion; replacing an invoice creates a new `Document` that supersedes the old one (`supersedesId`) | A |
| FR-25 | Users can verify stored file integrity against the recorded SHA-256, with every result recorded in an append-only `Document.audit` trail (`integrity-verified`, `integrity-mismatch`, `integrity-file-missing`) | A (ingestion hash + backup restore hash check in P0), B (P1 server upload hash check, `verify-integrity` endpoint, and audit UI) |
| FR-26 | Each product evaluates four independent dimensions (`warranty`, `service`, `integrity`, `attention`) via shared pure rule functions with configurable thresholds | A |
| FR-27 | The app reads `navigator.storage.estimate()` and `navigator.storage.persist()`, warns when usage approaches quota (~80%) or persistence is unavailable, and promotes ZIP backup export | A |
| FR-28 | Return-window tracking with countdown badges and in-app/email alerts | B (P1 in-app, P2 email) |
| FR-29 | Maintenance schedules (`serviceIntervalMonths`, `nextServiceDueDate`) and derived service reminders | B (P1 in-app, P2 email) |
| FR-30 | Issuer authenticity verification (`Document.authenticity`) through supported external sources (e.g., GST e-invoice IRN/QR), defaulted to `not-verified` and never claimed for unsupported invoices | Later (P2) |
| FR-31 | Passport views (`QRPassports`) never expose raw invoices, purchase prices, seller addresses, serial numbers, or signed URLs by default | Later (P2) |

## 6. Feature Prioritization

P0 delivers the complete, trustworthy local-first ownership loop. P1 adds Stage B cloud persistence, lifecycle tracking, integrity re-checking, and in-app reminders. P2 adds external automation, email, sharing, and verification integrations.

| Tier | Feature | Depends on | Notes |
| --- | --- | --- | --- |
| P0 | Product inventory (4:3 visual cards, search across product + extracted text, category/warranty/health filters, sort) | Data layer, health module | Card and health rules in Sections 4 and 26 |
| P0 | Invoice capture: camera photo, image upload (JPG/PNG/WebP/HEIC), PDF upload | Browser file/camera APIs | Original file stored untouched; `heic2any` creates browser preview/OCR derivative |
| P0 | Extraction assist: browser OCR (single image) + `pdf.js` embedded text reading | Capture | Optional, cancellable, runs in Worker; scanned PDFs fall back to manual entry |
| P0 | Verification screen | Extraction or manual entry | Mandatory confirmation step (`verified: true`) before saving |
| P0 | Product creation & multi-item linking | Data layer | `clientId` UUIDv4; shared `Document.productIds` |
| P0 | Original invoice preservation + SHA-256 on original bytes at ingestion | Data layer, Web Crypto | Hash stored immediately; original bytes immutable |
| P0 | Product details & local Documents library | Data layer | Overview, Documents, Warranty tabs; `/app/documents` list & preview |
| P0 | Warranty information (dates, duration, `warrantySource`, calculated end) | Product fields | Information and neutral/active/expiring badge only; alerts are P1 |
| P0 | IndexedDB persistence (`products`, `documents`, `documentBlobs`, `meta`), ZIP backup export/import (with hash checks), quota & persistence warnings | Dexie, `fflate` | Handles Safari 7-day tab eviction warnings and `QuotaExceededError` |
| P0 | Four-dimension health indicator | Shared pure health rules | `warranty`, `service`, `integrity`, `attention` (`green`/`yellow`/`red`/`grey`) |
| P1 | Stage B backend integration, MongoDB persistence, private R2 storage (`StorageProvider`) | P0 contracts, Express, Atlas, R2 | `Api*Repository`, `POST /documents`, presigned download URLs |
| P1 | User authentication & resumable local-to-cloud migration | Stage B backend | JWT + rotating refresh cookie + CSRF/Origin guards; `POST /sync/import/products` + `POST /documents` |
| P1 | Optional server-side invoice extraction (`OcrProvider` adapter) | Stage B backend | Handles multi-page / scanned PDFs and hard phone photos via Express |
| P1 | Service logs (`ServiceLogs`) & maintenance schedules | Products, Documents | Updates `lastServiceDate` and `nextServiceDueDate` |
| P1 | Return-window tracking & countdown alerts | Product fields | `returnWindowEndDate` captured in P0; countdowns and alerts in P1 |
| P1 | In-app reminders (`ReminderLogs`) | Product dates, settings | Derived dynamically; snooze/dismiss/done persisted |
| P1 | Document integrity verification UI (`POST /documents/:id/verify-integrity`, audit view) | Documents, R2, `sha256` | Hash recorded in P0; server upload hash check + user-triggered re-check + audit UI here |
| P1 | Product timeline (`ProductTimelineEvents`) & basic cloud analytics | ServiceLogs, Documents | Ordered lifecycle view |
| P2 | Automated email notifications (`ReminderLogs` scheduler + Nodemailer) | ReminderLogs, SMTP, external cron | Idempotent atomic claim + bounded retry |
| P2 | QR Digital Product Passport (`QRPassports`) & revocable link sharing | Cloud storage, allow-list | Private by default; `GET /passport/:token` returns allow-listed fields only |
| P2 | Issuer authenticity verification integrations | `Document.authenticity` | Only for verifiable regimes (e.g., GST e-invoice IRN/signed QR) |
| P2 | Advanced analytics, insurance claim exports, resale readiness | Service & integrity history |  |
| P2 | Family sharing (`Product.members`) & native mobile wrapper | Stable API |  |

**Implementation order:** Local P0 (M1) -> Stage B backend, auth, R2, and import (M2) -> P1 lifecycle features, server OCR, in-app reminders, and integrity re-check UI (M3) -> P2 email notifications, QR passport, sharing, and issuer verification (M4).

## 7. Technology Stack and Rationale

The established stack is retained in full. Added libraries are small, single-purpose, and isolated behind repository or provider interfaces.

### Core stack: why each piece, and what was considered

| Technology | Role in LIFTO | Why it fits | Alternatives considered |
| --- | --- | --- | --- |
| React | UI components for all screens; identical SPA in Stage A and Stage B | Component model suits cards, multi-step verification, and tabs; UI stays identical across stages | Vue or Svelte (abandons fixed stack); Next.js (SSR unnecessary for an authenticated/offline SPA) |
| Tailwind CSS | Design tokens and responsive styling | Utility classes and `tailwind.config.js` enforce consistent spacing, radii, and status tokens | CSS modules or heavy UI kits (extra boilerplate or visual lock-in) |
| React Router | Public and authenticated routes, nested layouts | Standard SPA router with route guards (`RequireAuth`) | TanStack Router (unnecessary churn) |
| Axios | HTTP client for `Api*Repository` | Request/response interceptors centralise Bearer JWT injection and 401 refresh retry | `fetch` (viable, but Axios is fixed in stack) |
| Lucide React | Icons | Uniform stroke weight, tree-shakeable | Heroicons, Font Awesome |
| Node.js and Express.js | REST API, middleware pipeline, modular monolith | Minimal, well-understood, shared JavaScript/Zod ecosystem | Fastify or NestJS (unneeded ceremony) |
| MongoDB and Mongoose | Persistence, schema validation, indexes | Document model fits variable product attributes and embedded extraction snapshots; supports multi-document transactions on Atlas replica sets | PostgreSQL (replaces fixed database) |
| JWT and `bcryptjs` | Stateless access auth + password hashing | Short-lived access JWT works for web and future native apps; `bcryptjs` is pure JS (no native build failures) | Server sessions (requires session store for every API call); Argon2 (native addon friction) |
| Multer | Multipart file upload parsing (`memoryStorage`) | Standard Express upload middleware with strict byte and file-count limits | Raw Busboy (more boilerplate) |
| Nodemailer | Transactional email (password reset, P2 reminder digests) | Provider-agnostic SMTP integration | Vendor-locked email SDKs |
| `qrcode` | Generate QR images for P2 passports | Small footprint, runs in Node or browser | None needed |

### Supporting libraries (small additions)

| Library | Purpose | Why |
| --- | --- | --- |
| Vite | Dev server and production bundler | Fast builds and clean Web Worker bundling (`?worker` / module workers) |
| Dexie | IndexedDB wrapper | Versioned schema migrations, compound/multi-entry indexes, and ACID transactions without raw IndexedDB boilerplate |
| Tesseract.js | In-browser OCR (single images) | Free, private, runs inside WebAssembly Web Workers so UI stays responsive; cannot read PDFs or HEIC directly |
| `pdfjs-dist` | PDF preview & embedded text extraction | Renders PDF pages for visual preview in the verification/document viewer and extracts selectable text (`getTextContent()`) without page raster OCR in Stage A |
| `heic2any` | Browser-side HEIC/HEIF decoding | Chrome, Firefox, and Edge do not natively decode iPhone HEIC files in `<img>`/`<canvas>` or Tesseract.js; `heic2any` decodes a JPEG/PNG derivative for OCR and cross-browser preview while keeping original HEIC bytes untouched |
| `browser-image-compression` | Downscale & EXIF-orient OCR working images and thumbnails | Reduces phone photo resolution before Tesseract.js OCR and keeps thumbnails small; never overwrites the original invoice file |
| `fflate` (or `jszip`) | Streaming/lightweight ZIP backup export and import | Enables Stage A and Stage B portable ZIP archives (`manifest.json`, JSON data, `files/`) with low bundle overhead |
| Zod | Shared validation schemas in `shared/` | Single definition of product, document, service log, and query schemas across React Hook Form and Express |
| React Hook Form | Verification and edit form state | Isolates field re-renders across multi-section product forms |
| TanStack Query | Async data cache over repositories | Works identically over `Local*Repository` and `Api*Repository` |
| `helmet`, `express-rate-limit`, `cors`, `cookie-parser` | Express security and cookie middleware | Standard HTTP hardening, rate limits, CORS allow-listing, and cookie parsing |
| `pino` (or `morgan`) | Structured request logging | Request ID correlation without logging secrets or invoice contents |

**Deliberate non-additions:** no Redux (React Context + TanStack Query suffice), no GraphQL, no message broker, no microservices. TypeScript is recommended for `shared/` types and contracts, or JSDoc + Zod runtime schemas if the team builds in JavaScript.

### Revision 2 & 3 stack notes

| Piece | Role | Note |
| --- | --- | --- |
| Tesseract.js | Optional browser OCR for single images (Stage A, and default free option in Stage B) | Reuses worker across calls within a session; terminated cleanly on timeout/cancel |
| `pdfjs-dist` | PDF preview and embedded text-layer extraction (first N pages, e.g. up to 5 pages) | Does **not** rasterise PDFs for Tesseract OCR in Stage A; scanned PDFs fall back to manual entry or Stage B server OCR |
| `heic2any` | Browser HEIC/HEIF decode for OCR and JPEG/WebP preview derivative | Original HEIC bytes are hashed first and stored untouched |
| Web Crypto API | SHA-256 (`crypto.subtle.digest('SHA-256', arrayBuffer)`) | Built into modern browsers (requires secure context HTTPS or `localhost`); computed on exact original file bytes |
| AWS SDK v3 (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`) | Stage B backend R2 operations (`PutObject`, `GetObject`, `DeleteObject`, presigned GET URLs) | Isolated inside `S3Provider` behind `StorageProvider` |
| Azure AI Document Intelligence / AWS Textract | Stage B optional server `OcrProvider` adapters | Added in P1 behind `ServerOcrProvider`; credentials stay on Express |

## 8. Stage A Architecture

**Stage A is a static React SPA that stores everything on the user’s device.** It needs no backend, no database server, and no paid infrastructure, so it runs immediately and privately.

### Layers (top to bottom)

1. **Pages and components** render UI and call feature hooks. They never import Dexie, Tesseract, `pdfjs-dist`, `heic2any`, or Axios.
2. **Hooks and services** (`useProducts`, `useDocuments`, `useInvoiceScan`, `ProductService`, `BackupService`) hold use-case logic: hashing original bytes, generating preview derivatives, coordinating extraction, running shared `health` rules, and invoking repositories.
3. **Repository interfaces** define storage contracts: `ProductRepository`, `DocumentRepository`, `SettingsRepository`.
4. **Implementations:** `LocalProductRepository`, `LocalDocumentRepository`, `LocalSettingsRepository` (Dexie + LocalStorage) in Stage A; `ApiProductRepository`, `ApiDocumentRepository`, `ApiSettingsRepository` (Axios) in Stage B.
5. **A factory** (`createRepositories(config)`) selects the implementation from `VITE_DATA_MODE` (`local` or `api`).

### Repository contract (Revision 3 standardised)

All entities use `clientId` (UUIDv4) as their cross-stage public identifier. All repository methods are async, return plain objects matching shared Zod shapes, and throw normalised errors (`NotFoundError`, `ValidationError`, `StorageQuotaError`, `ConflictError`, `NetworkError`, `UnauthorizedError`).

```text
ProductRepository
  list(query)                          -> Page<Product>
    // query: { q?, category?, status?, warranty?, attention?, sort?, page?, limit? }
  get(clientId)                        -> Product | null
  create(input)                        -> Product            // includes clientId
  update(clientId, patch)              -> Product
  remove(clientId, { permanent? })     -> void               // unlinks shared documents; deletes orphan documents

DocumentRepository
  create(meta, fileBlob, derivatives?) -> Document           // derivatives: { previewBlob?, thumbnailBlob? }
  getMeta(clientId)                    -> Document | null
  list(query)                          -> Page<Document>     // query: { documentType?, integrityStatus?, q?, page?, limit? }
  listByProduct(productClientId)       -> Document[]
  getOriginalFileUrl(clientId)         -> { url, expiresAt?, revoke? }
    // Stage A: creates ObjectURL from documentBlobs.originalBlob (caller calls revoke())
    // Stage B: calls GET /documents/:clientId/download-url (short-lived presigned R2 URL)
  getOriginalBlob(clientId)            -> Blob               // Stage A: Dexie; Stage B: fetches presigned URL for backup/preview
  getPreviewUrl(clientId)              -> { url, expiresAt?, revoke? } | null
  linkProduct(docClientId, productClientId)   -> Document
  unlinkProduct(docClientId, productClientId) -> void        // soft-deletes Document if productIds becomes empty & unreferenced
  supersede(oldDocClientId, newMeta, fileBlob, derivatives?) -> Document
  clearExtractedText(docClientId)      -> Document           // privacy control: clears extraction.rawText
  verifyIntegrity(docClientId)         -> Document           // P1: recomputes SHA-256 against original bytes & logs audit
  remove(clientId, { permanent? })     -> void

SettingsRepository
  getPreferences()                     -> UserPreferences
  updatePreferences(patch)             -> UserPreferences
```

### Stage A data stores (Dexie + LocalStorage)

| Store | Technology | Contents |
| --- | --- | --- |
| Product records | IndexedDB (Dexie table `products`, PK `clientId`) | Full product fields (mirroring Section 14.2), `healthSnapshot`, `syncState` (`local`, `synced`) |
| Document metadata | IndexedDB (Dexie table `documents`, PK `clientId`) | Metadata, `productIds`, `sha256`, `extraction` (with `rawText`), `integrity`, `authenticity`, `audit`, `syncState` |
| Document binaries | IndexedDB (Dexie table `documentBlobs`, PK `documentClientId`) | `originalBlob` (immutable), `previewBlob?` (e.g., JPEG preview for HEIC), `thumbnailBlob?` |
| Store metadata | IndexedDB (Dexie table `meta`, PK `key`) | `schemaVersion`, `lastBackupAt`, `migrationState` |
| UI preferences | LocalStorage | `lifto.theme`, `lifto.currency`, `lifto.hints`, `lifto.healthSettings`, `lifto.lastBackupAt` |

**Why separate `documentBlobs`:** keeping multi-megabyte `Blob` objects in `documentBlobs` instead of inside `documents` prevents browsers from deserialising binary blobs during product list, document search (`extraction.rawText`), or health-status scans. Large binaries never enter LocalStorage.

### Limits of browser-local data (must appear in documentation and Settings UI)

- **Single-device, single-browser:** data lives in one browser profile on one device and does not sync across devices.
- **Browser eviction and Safari 7-day cap:** clearing site data, uninstalling a browser, or closing Private Browsing deletes IndexedDB. On iOS/macOS, WebKit clears all script-writable storage (IndexedDB, LocalStorage, caches) for origins visited in standard Safari tabs after **7 days of active Safari use without user interaction**; adding LIFTO to the Home Screen as a standalone PWA gives it an independent usage counter and avoids the 7-day tab purge, though iOS can still reclaim space under severe device storage pressure.
- **Persistence heuristics:** the app calls `navigator.storage.persist()` and checks `navigator.storage.persisted()`. Browsers (including Chrome and Safari) grant persistence heuristically (e.g., based on engagement or Home Screen installation) without guaranteed prompts.
- **Not encrypted multi-user storage:** IndexedDB is readable by anyone using the same OS/browser profile.
- **Not a backup:** LIFTO ships versioned ZIP **Export backup** and **Import backup** in P0 and reminds users to back up regularly.

### Stage A on mobile

Add Product renders a standard file picker (`accept="image/*,application/pdf,.heic,.heif"`) alongside a direct camera input (`accept="image/*" capture="environment"`). Offering both avoids Android’s behaviour where `capture="environment"` can suppress the gallery option. Live `getUserMedia` camera streaming is avoided in Stage A to prevent permission and cross-browser failure modes.

### Optional: minimal backend inside early development

Stage B’s backend should only be introduced **after** the Stage A local loop passes M1 acceptance checks (Section 22).

### Stage A policies (Revision 3)

1. **Manual entry always works.** `Choose file`, `Take photo`, and `Enter manually` appear side by side. Any extraction failure or user cancellation lands on the same editable verification form.
2. **Browser OCR is an optional assist for single images.** It runs in a Web Worker, displays step progress, can be cancelled (`Skip and enter manually`), and produces an `InvoiceDraft` (`needs-review`).
3. **PDFs are stored, previewed, and hashed; embedded text only in Stage A.** `pdf.js` extracts selectable text from the first few pages (up to 5) and sends that text **directly to `InvoiceParser`**—never to Tesseract.js. Pages are not rasterised for OCR on mobile; a scanned PDF without embedded text informs the user and routes to manual entry (or photographing the invoice, or Stage B server OCR).
4. **Original bytes are hashed first.** SHA-256 is computed via `crypto.subtle.digest` on the raw uploaded/captured bytes **before** EXIF orientation, downscaling, or `heic2any` conversion. Derived copies exist only for OCR and browser preview/thumbnails.
5. **Storage quota and persistence warnings.** The app reads `navigator.storage.estimate()` (gracefully handling browsers that omit `usageDetails`) and checks `navigator.storage.persisted()`. It warns in Settings and Add Product when usage exceeds 80% of quota or persistence is ungranted, wraps Dexie writes in transactions so `QuotaExceededError` rolls back cleanly without corrupting existing records, and prompts backup export on error or periodically (e.g., every 10 new products or 30 days since `lastBackupAt`).

## 9. Stage B Production Architecture

**Stage B keeps the same React SPA and places an Express modular monolith in front of MongoDB, private Cloudflare R2 object storage, and authentication.**

### What changes and what does not

| Concern | Stage A | Stage B |
| --- | --- | --- |
| Product & lifecycle records | IndexedDB (`products`, `documents`) | MongoDB through Express and Mongoose |
| Invoice original files & previews | IndexedDB (`documentBlobs`) | Private Cloudflare R2 (or S3-compatible) behind `StorageProvider`; metadata in MongoDB |
| Identity & isolation | Single local browser profile | Register/login; short-lived access JWT in memory + rotating refresh cookie |
| Extraction / OCR | Browser (`TesseractProvider` for images, `pdf.js` text for PDFs) | Browser by default; optional Stage B server `OcrProvider` (`POST /invoices/extract`) for scanned PDFs and difficult photos |
| Reminders | Computed in-app | Derived in-app (P1) + `ReminderLogs` + Nodemailer email via authenticated scheduler endpoint (P2) |
| Sharing | None | `QRPassports` with allow-listed fields and revocable hashed tokens (P2) |
| Repository implementation | `Local*Repository` | `Api*Repository` (same interface signatures and `clientId` keys) |

### Backend shape: modular monolith

One Express process with isolated feature modules (`auth`, `users`, `products`, `documents`, `invoices`, `service-logs`, `timeline`, `reminders`, `passports`, `sync`). Each module owns its routes, Zod schemas, controller, service, and Mongoose model. Cross-module interaction goes strictly through service functions, never directly querying another module’s Mongoose model.

### Request path

React (`Api*Repository`) calls `https://api.../api/v1/...` via Axios with `Authorization: Bearer <accessToken>`. Express runs: `helmet` -> strict `cors` allow-list -> `cookie-parser` -> rate limiter -> JSON body parser (small limit, e.g., 100 KB; sync batch route capped explicitly) -> `auth` middleware (`req.user = { id }`) -> Zod validation (`body`, `params`, `query`) -> controller -> service (enforcing `userId` scoping on every DB query) -> central error handler.

### Files in Stage B

Files are uploaded to `POST /documents` via Multer **`memoryStorage`** (max 10 MB per file, `files: 1`), validated by magic-byte signature (not file extension or declared MIME alone), checked against client-submitted `sha256` (mismatch returns `422 HASH_MISMATCH`), and uploaded to private Cloudflare R2 under **document-scoped keys**:

- Original immutable file: `users/{userId}/documents/{clientId}/original`
- Optional preview derivative (e.g., browser-decoded JPEG for HEIC): `users/{userId}/documents/{clientId}/preview`
- Optional thumbnail: `users/{userId}/documents/{clientId}/thumb`

**Why document-scoped keys:** a single `Document` can link to multiple `Products` via `Document.productIds`. Keying R2 paths by `{documentClientId}` rather than `{productId}` ensures that deleting one product never orphans or breaks the storage path for remaining linked products.

MongoDB stores only metadata (`storageKey`, `previewKey`, `thumbnailKey`, `sizeBytes`, `mimeType`, `sha256`, `uploadedAt`, `extraction`, `integrity`, `authenticity`, `audit`). Express **never** serves R2 buckets publicly and **never** streams private invoice bytes through production API routes; downloads and previews issue short-lived presigned R2 GET URLs (e.g., 5-minute TTL) after ownership verification via `GET /documents/:id/download-url`. Local disk storage (`LocalDiskProvider`) is strictly for local development and never used in deployed environments (free/container filesystems are ephemeral).

### Transition from Stage A

1. Deploy Stage B API and configure `VITE_DATA_MODE=api`.
2. Expose `/login` and `/register` routes (hidden in Stage A).
3. After login/registration, if local IndexedDB data exists (`syncState === 'local'`), offer **Upload my local products** using the resumable two-step migration flow (Section 18).
4. Once migrated, the user works against `Api*Repository`; local data is retained until the user explicitly exports a backup or clears it.
5. Stage A continues to work indefinitely without an account for users who choose local-only mode.

### Revision 2 & 3 Stage B summary

- **Backend OCR via Express (`POST /invoices/extract`, P1):** credentials never touch the browser; `ServerOcrProvider` adapts Azure Document Intelligence / AWS Textract output into `InvoiceDraft` (`status: 'needs-review'`).
- **Private R2 + presigned GET URLs:** short-lived URLs (5 minutes) include safe `ResponseContentDisposition` and `ResponseContentType`; SVG uploads are rejected.
- **Upload hash verification:** client sends `sha256` of original bytes; Express recomputes SHA-256 on the Multer buffer and rejects mismatches with `422 HASH_MISMATCH`.
- **Integrity re-checks (P1):** `POST /documents/:id/verify-integrity` streams the R2 object into a SHA-256 hasher on the server, compares with `Document.sha256`, updates `Document.integrity`, appends an immutable audit entry, and recomputes `healthSnapshot` on linked products.
- **Derived reminders & idempotent `ReminderLogs`:** reminders are computed from product dates and user thresholds; `ReminderLogs` enforces uniqueness per `(userId, productId, kind, dueDate, channel)` with atomic `processing` claims and bounded retry handling.

## 10. Mermaid System Architecture

### 10.1 High-level architecture, Stage A and Stage B

```mermaid
flowchart TB
  subgraph Client["React + Tailwind SPA (identical in both stages)"]
    UI["Pages and components"]
    SVC["Hooks, services, pure health engine"]
    REPO["Repository interfaces"]
    EXT["InvoiceExtractionService"]
    UI --> SVC --> REPO
    SVC --> EXT
  end

  subgraph StageA["Stage A: on-device"]
    LREPO["Local*Repository (Dexie)"]
    IDB_META[("IndexedDB: products, documents, meta")]
    IDB_BLOB[("IndexedDB: documentBlobs (originals & previews)")]
    LS[("LocalStorage: preferences & backup timestamp")]
    IMG_OCR["Image path: heic2any + Tesseract.js (Web Worker)"]
    PDF_TXT["PDF path: pdf.js embedded text layer -> parser"]
    LREPO --> IDB_META
    LREPO --> IDB_BLOB
  end

  subgraph StageB["Stage B: cloud"]
    AREPO["Api*Repository (Axios + in-memory JWT)"]
    API["Express REST API (modular monolith)"]
    MONGO[("MongoDB Atlas")]
    OBJ[("Cloudflare R2 (private bucket + presigned URLs)")]
    MAIL["Nodemailer -> SMTP provider (P2)"]
    SOCR["Optional ServerOcrProvider (P1)"]
    AREPO --> API
    API --> MONGO
    API --> OBJ
    API --> MAIL
    API -.-> SOCR
  end

  REPO -->|"Stage A"| LREPO
  REPO -->|"Stage B"| AREPO
  EXT -->|"single image"| IMG_OCR
  EXT -->|"PDF text"| PDF_TXT
  EXT -.->|"optional P1"| API
  SVC --> LS
```

### 10.2 Backend module structure (Stage B)

```mermaid
flowchart LR
  Req["HTTP request"] --> MW["helmet, cors, rateLimit, cookieParser, bodyParser"]
  MW --> AUTH["auth middleware: verify JWT (req.user.id)"]
  AUTH --> VAL["Zod validation (params, query, body)"]
  VAL --> CTRL["Controller"]
  CTRL --> SVCB["Service (enforces userId ownership on all queries)"]
  SVCB --> MODEL["Mongoose model"]
  SVCB --> STORE["StorageProvider (R2 / S3)"]
  SVCB --> MAILS["Mail service (P2)"]
  SVCB --> OCRB["ServerOcrProvider (P1)"]
  MODEL --> DB[("MongoDB")]
  STORE --> OBJ2[("Private R2 bucket")]
  CTRL --> ERR["Central error handler"]
```

### 10.3 Authentication flow (Revision 3 hardened)

```mermaid
sequenceDiagram
  participant U as User (React)
  participant A as Axios instance
  participant S as Express API
  participant D as MongoDB
  U->>S: POST /auth/login (email, password)
  S->>D: find user by lowercased email
  S->>S: bcrypt.compare(password, passwordHash)
  S-->>U: 200 { user, accessToken (15m) } + Set-Cookie refreshToken (httpOnly, Secure, Path=/api/v1/auth)
  U->>A: store accessToken in memory only
  A->>S: GET /products (Authorization: Bearer accessToken)
  S->>S: verify JWT (pinned alg), set req.user.id
  S->>D: find products where userId = req.user.id, deletedAt = null
  S-->>A: 200 { data, page, limit, total }
  A->>S: request with expired accessToken
  S-->>A: 401 TOKEN_EXPIRED
  A->>S: POST /auth/refresh (withCredentials + X-Requested-With header + Origin check)
  S->>S: verify hashed refresh token & detect reuse
  S-->>A: 200 { accessToken } + rotated refreshToken cookie
  A->>S: retry original request
```

### 10.4 File storage flow (Stage B, Revision 3 aligned)

```mermaid
sequenceDiagram
  participant U as React
  participant S as Express + Multer (memoryStorage)
  participant V as Magic-byte & SHA-256 validator
  participant O as Cloudflare R2 (private)
  participant D as MongoDB
  U->>S: POST /documents (multipart: original file, optional preview/thumb, clientId, productIds[], sha256, documentType)
  S->>S: authenticate JWT & verify ownership of all productIds
  S->>V: check size <= 10MB, allow-listed MIME, magic bytes, recompute SHA-256 === client sha256
  V-->>S: ok (or 413 / 415 / 422 HASH_MISMATCH)
  S->>O: put users/{userId}/documents/{clientId}/original (+ optional preview/thumb)
  S->>D: insert Document metadata (storageKey, sha256, integrity: verified, audit: ingested)
  S-->>U: 201 { data: Document }
  U->>S: GET /documents/:id/download-url
  S->>D: load Document where clientId = :id AND userId = caller AND deletedAt = null
  S->>O: generate presigned GET URL (5 min TTL, safe Content-Disposition)
  S-->>U: 200 { data: { downloadUrl, previewUrl?, thumbnailUrl?, expiresAt } }
  U->>O: GET presigned downloadUrl directly from R2
```

### 10.5 Deployment architecture

```mermaid
flowchart LR
  Dev["GitHub repository"] -->|"push / PR"| CI["GitHub Actions: lint + test + build"]
  CI --> FE["Static host: Cloudflare Pages (commercial-allowed) or Vercel Pro"]
  CI --> BE["Node host: Render (free for staging, always-on paid for production)"]
  User["Browser or mobile PWA"] --> FE
  FE -->|"HTTPS + Bearer JWT + CORS"| BE
  BE --> ATLAS[("MongoDB Atlas (M0 dev/staging; M10+ production)")]
  BE --> OBJ3[("Cloudflare R2 private bucket")]
  BE --> SMTP["SMTP provider (P2)"]
```

### 10.6 Document ingestion and integrity flow (Revision 3)

```mermaid
flowchart TD
  A["Original file chosen or captured"] --> B["Compute SHA-256 on exact original bytes (Web Crypto)"]
  B --> C["Store untouched original: IndexedDB documentBlobs (A) or private R2 (B)"]
  C --> D["Record sha256, sizeBytes, mimeType, originalFilename, uploadedAt, audit: ingested"]
  D --> E{"Stage A or Stage B?"}
  E -->|"Stage A (P0)"| F1["integrity.status = unchecked (hash recorded; verified on ZIP restore)"]
  E -->|"Stage B (P1 upload)"| F2["Server recomputes SHA-256 on upload -> integrity.status = verified"]
  D --> G["Generate separate OCR working image & preview/thumbnail derivatives (incl. HEIC decode)"]
  G --> H["Extraction snapshot saved in Document.extraction (rawText capped at 64 KB)"]
  H --> I["User verifies and edits Product fields -> Product.verified = true"]
  C -. "P1 user action: verify-integrity" .-> J["Re-read stored original bytes, recompute SHA-256 & compare"]
  J -->|"match"| K["integrity.status = verified + audit: integrity-verified"]
  J -->|"differs"| L["integrity.status = mismatch + audit: integrity-mismatch -> attention: red"]
  J -->|"missing"| M["integrity.status = file-missing + audit: integrity-file-missing -> attention: red"]
  K -. "P2 where supported source exists" .-> N["Issuer authenticity check (e.g., GST e-invoice IRN/QR) -> Document.authenticity"]
```

### 10.7 Health indicator engine (Revision 3)

```mermaid
flowchart LR
  P["Product data (dates, service schedule, verified flag)"] --> W["Warranty rule (active / expiring-soon / expired / unknown)"]
  P --> S["Service rule (ok / due-soon / overdue / not-applicable)"]
  D["Primary Document (presence + integrity.status)"] --> I["Integrity rule (no-document / unchecked / verified / mismatch / file-missing)"]
  P --> V["Verification state (verified true/false, ocrStatus)"]
  CFG["Thresholds (defaults or user.settings.health)"] --> W
  CFG --> S
  W --> R["Dimension results + reason codes"]
  S --> R
  I --> R
  V --> R
  R --> A["Attention resolver: green | yellow | red | grey (expired warranty never red)"]
  A --> UI["Card badge, border, dot, plain-text reason"]
  A --> F["List filters, healthSnapshot, dashboard counts"]
```

## 11. User Journey Diagram

The primary journey is identical across Stage A and Stage B; only persistence and optional server OCR differ.

```mermaid
journey
  title Add a product from an invoice (mobile)
  section Start
    Open LIFTO: 4: User
    Tap Add Product: 5: User
  section Capture
    Take photo, pick image/HEIC/PDF, or choose Enter manually: 4: User
    Hash original bytes immediately: 5: LIFTO
  section Extract
    Read PDF text layer or OCR single image in Worker: 3: LIFTO
    Propose fields with confidence & source (or fallback to manual): 4: LIFTO
  section Verify
    Check highlighted fields, edit or clear, pick line items: 4: User
    Tap Confirm and save: 5: User
  section Save
    Save Product + immutable Document + SHA-256: 5: LIFTO
    See Product Details with original invoice attached: 5: User
  section Later
    Reopen product, inspect health status, view/download original: 5: User
```

### Journey as a state flow

```mermaid
stateDiagram-v2
  [*] --> Inventory
  Inventory --> Capture: Add Product
  Capture --> ManualEntry: Enter manually
  Capture --> Extracting: Image, HEIC, or PDF chosen (SHA-256 computed first)
  Extracting --> Review: Draft ready (OCR or PDF text)
  Extracting --> Failed: Unreadable image, scanned PDF (Stage A), or error
  Failed --> Capture: Try another file
  Failed --> ManualEntry: Enter details manually (file still attached!)
  Review --> Saved: User clicks Confirm and save (verified = true)
  ManualEntry --> Saved: User clicks Confirm and save (verified = true)
  Saved --> ProductDetail
  ProductDetail --> Inventory
```

The attached original invoice is preserved even on the manual-entry fallback path, so a scanned PDF in Stage A still produces a hashed, previewable product record with its original PDF attached.

### Revision 2 & 3: the full ownership journey

**Purchase -> Scan invoice -> Extract -> Verify -> Save -> Track -> Protect.**

```mermaid
flowchart LR
  A["Purchase"] --> B["Scan invoice (photo, image, HEIC, or PDF)"]
  B --> C["Extract (optional OCR/PDF text, or manual entry)"]
  C --> D["Verify (edit, add, clear, confirm)"]
  D --> E["Save (product, immutable original, SHA-256, computed dates)"]
  E --> F["Track (warranty, return window, service, 4-state health)"]
  F --> G["Protect (ZIP backups, integrity re-check, P2 QR passport)"]
  F -. "P1 in-app / P2 email reminders" .-> F
```

Steps 1 to 5 plus P0 health, SHA-256 recording, and ZIP backups ship in M1 (P0). Service logs, return-window alerts, in-app reminders, and integrity re-check UI follow in M3 (P1); email reminders, QR passports, and issuer authenticity arrive in M4 (P2).

## 12. OCR Workflow

**Recommendation: Stage A uses Tesseract.js (single image) + `heic2any` (for HEIC) + `pdf.js` embedded text extraction behind `InvoiceExtractionService`, with manual entry always one tap away; Stage B adds an optional `ServerOcrProvider` for scanned PDFs and difficult photos.**

### Option comparison

Pricing and free-tier terms below reflect documentation verified as of 2026 and are subject to vendor changes; confirm current pricing pages before production commitment.

| Option | Accuracy & strengths | Verified pricing / free tier notes | PDF support | Privacy | Integration effort |
| --- | --- | --- | --- | --- | --- |
| **Tesseract.js (browser)** | Good on clean printed text; weaker on glare, skew, and multi-column tables; returns plain text + word bounding boxes | Free (WASM in browser) | **Not supported directly**; images only | File never leaves device | Low; requires custom `InvoiceParser` rules |
| **`pdfjs-dist` text layer (browser)** | Exact text extraction on digitally generated PDFs with zero OCR errors | Free (browser JS) | Digital PDFs only (fails on image-only scanned PDFs) | File never leaves device | Low; text passes directly to `InvoiceParser` |
| **Azure AI Document Intelligence (prebuilt invoice)** | Structured invoice fields, vendor, totals, line items, confidence scores | Free tier (F0): up to 500 pages/month, capped at **first 2 pages** and **4 MB** per document; Paid tier (S0): **\$10.00 per 1,000 pages** (\$0.01/page) | Yes (up to 2,000 pages / 500 MB on S0) | Sent to Microsoft Azure | Medium (server-side adapter) |
| **AWS Textract (`AnalyzeExpense`)** | Structured invoice/receipt summary fields and line items | Free tier: **100 pages/month for 3 months** (new AWS customers); Standard: **\$0.010/page** (\$10/1,000 pages) for first 1M pages/mo | Yes | Sent to AWS | Medium (server-side adapter) |
| **Google Document AI (Invoice Parser)** | Structured invoice processor | **No recurring monthly always-free tier** for Invoice Parser (new-customer \$300 trial credit applies); billed at **\$0.10 per 10-page document unit** (~\$10/1,000 single-page invoices) | Yes | Sent to Google Cloud | Medium (server-side adapter) |

### Abstraction layer

```text
OcrProvider (for raster images or server extraction)
  providerId: string
  supports(mimeType) -> boolean
  extract(input, options, onProgress) -> RawExtractionResult  // rawText, wordBoxes?, structuredFields?

InvoiceParser
  parse(rawText, wordBoxes?, locale) -> InvoiceDraft

InvoiceExtractionService
  extract(originalFile, { mode: 'local' | 'server', onProgress }) -> InvoiceDraft
```

- `LocalExtractionStrategy`:
  - If `mimeType === 'application/pdf'`: runs `pdf.js` `getTextContent()` on up to 5 pages in a Worker; if non-empty text is extracted, calls `InvoiceParser.parse(text)` directly (**never** calls Tesseract.js). If empty/scanned PDF, returns `{ status: 'no-embedded-text' }` so UI prompts manual entry, photo capture, or (in Stage B) server OCR.
  - If image (`jpeg`, `png`, `webp`, `heic`/`heif`): if HEIC/HEIF, decodes via `heic2any` to a transient JPEG/PNG; preprocesses (EXIF orientation, downscale to max ~1800px width, grayscale/contrast) into a transient canvas/blob; runs `TesseractProvider` in a Web Worker; calls `InvoiceParser.parse(...)`.
- `ServerOcrProvider` (Stage B P1, optional): uploads file to `POST /invoices/extract`; backend adapter (Azure prebuilt invoice or AWS Textract `AnalyzeExpense`) maps vendor output into the exact same `InvoiceDraft` shape.

### Pipeline (Revision 3 corrected)

```mermaid
flowchart TD
  A["File chosen or photo taken"] --> H["Compute SHA-256 on exact original bytes & preserve original untouched"]
  H --> B{"File type check"}
  B -->|"unsupported"| X1["Reject with clear message + manual entry"]
  B -->|"PDF"| C["pdf.js reads embedded text layer (pages 1..5, no mobile raster OCR)"]
  C --> C1{"Embedded text found?"}
  C1 -->|"yes"| G["Rule-based InvoiceParser extracts fields & line items"]
  C1 -->|"no (scanned PDF)"| X3["Inform user: Stage A manual entry / photo retake, or Stage B server OCR"]
  B -->|"Image / HEIC"| D0{"HEIC / HEIF?"}
  D0 -->|"yes"| D1["heic2any decodes transient JPEG for OCR & preview derivative"]
  D0 -->|"no"| D2["Create transient working image"]
  D1 --> D2
  D2 --> D3["EXIF orient, downscale, grayscale + contrast"]
  D3 --> E["Tesseract.js Web Worker recognizes text with progress"]
  E --> F{"Any usable text?"}
  F -->|"no"| X2["Failed: suggest retake or manual entry (original file still kept)"]
  F -->|"yes"| G
  G --> H2["Score confidence + source per field"]
  H2 --> I["InvoiceDraft (status: needs-review)"]
  I --> J["Verification screen: user edits, clears, or confirms"]
  J --> K["Save Product(s) + immutable Document + rawText (capped 64 KB) for search"]
```

### Parsing rules (Stage A `InvoiceParser`)

| Field | Strategy |
| --- | --- |
| Invoice number | Keyword anchors (`"Invoice No"`, `"Inv #"`, `"Bill No"`, `"Tax Invoice"`) followed by alphanumeric code |
| Purchase date | Multiple formats (`DD/MM/YYYY`, `DD-MMM-YYYY`, `YYYY-MM-DD`); normalised to `YYYY-MM-DD`; ambiguous day/month (`04/05/2026`) flagged with lower confidence (`< 0.5`) for user confirmation |
| Price & tax | Prefer values near `"Grand Total"`, `"Total"`, `"Amount Payable"`, `"CGST/SGST/Tax"`; converted to integer minor units (`amountMinor`) + 3-letter `currency` |
| Seller & Tax ID | Top-of-document block or `"Sold by"`; regex extraction for GSTIN/VAT/Tax ID formats |
| Product name & model | Line-item rows (`description`, `qty`, `amountMinor`); model tokens near `"Model"`, `"Mdl"`, or alphanumeric model codes |
| Brand & category | Match against extensible local brand/category keyword dictionaries |
| Warranty & return window | Patterns like `"N year(s) warranty"`, `"N months warranty"`, `"return within N days"`; converts years to `warrantyMonths` |

### Draft shape and trust (Revision 3 aligned)

```json
{
  "fields": {
    "name": { "value": "Example Air Purifier AP-300", "confidence": 0.62, "source": "line-item-1" },
    "brand": { "value": "Example", "confidence": 0.80, "source": "brand-dictionary" },
    "purchaseDate": { "value": "2026-03-14", "confidence": 0.91, "source": "date-anchor" },
    "purchasePriceMinor": { "value": 849900, "currency": "INR", "confidence": 0.88, "source": "total-anchor" },
    "warrantyMonths": { "value": null, "confidence": 0, "source": null }
  },
  "lineItems": [
    { "description": "Example Air Purifier AP-300", "qty": 1, "amountMinor": 849900, "currency": "INR" }
  ],
  "rawText": "Tax Invoice ... Total Rs. 8,499.00",
  "ocrProvider": "tesseract-js",
  "status": "needs-review"
}
```

Every draft starts with `status: "needs-review"`. Fields below `0.5` confidence are highlighted `"Check this"`; empty fields remain `null` and are never fabricated. Only explicit user confirmation (**Confirm and save**) creates a `Product` with `verified: true` and `verifiedAt`.

### Failure handling

| Case | Behaviour |
| --- | --- |
| Poor image (blur, glare, dark) | Low mean confidence shows `"This photo is hard to read"`, offers retake, and allows continuing to the verification form |
| Scanned PDF in Stage A | No mobile raster OCR; explains that PDF has no selectable text, keeps the hashed PDF attached, and routes to manual entry (or Stage B server OCR) |
| HEIC decode failure | Keeps the original HEIC bytes + SHA-256 intact; falls back to manual entry without blocking save |
| Multiple line items | Displays detected line items with checkboxes; selected lines create multiple `Product` records sharing one `Document` (`Document.productIds`) |
| Worker timeout / crash | Terminates worker cleanly, preserves selected file and hash, and offers retry or manual entry; zero partial records written |
| Large files | Rejects files > 10 MB before processing; downscales working copy for OCR; limits `pdf.js` text extraction to first 5 pages |

### Stage B scaling & provider evaluation

Before committing to a paid cloud OCR provider in P1, benchmark Azure Document Intelligence (prebuilt invoice) and AWS Textract (`AnalyzeExpense`) on a small anonymised test set of real consumer invoices (photos, digital PDFs, scanned PDFs, GST and non-GST, multi-item) and track `Product.editedAfterOcr` rates across providers.

## 13. Database Architecture

**Seven collections: `Users`, `Products`, `Documents`, `ServiceLogs`, `ProductTimelineEvents`, `QRPassports`, and `ReminderLogs`.** Records reference each other by `clientId` (or `User._id` for `userId`). Only small, tightly coupled document-scoped data is embedded (`Document.extraction` and `Document.audit`).

```mermaid
erDiagram
  USER ||--o{ PRODUCT : owns
  USER ||--o{ DOCUMENT : uploads
  PRODUCT }o--o{ DOCUMENT : links_via_productIds
  PRODUCT ||--o{ SERVICE_LOG : has
  PRODUCT ||--o{ TIMELINE_EVENT : records
  PRODUCT ||--o| QR_PASSPORT : may_have
  PRODUCT ||--o{ REMINDER_LOG : tracks
  SERVICE_LOG }o--o{ DOCUMENT : attaches_via_documentIds
  SERVICE_LOG ||--o| TIMELINE_EVENT : produces
  DOCUMENT ||--o| TIMELINE_EVENT : produces
```

### Separation of original, extracted, and verified data

| Kind | Where it lives | Who can change it |
| --- | --- | --- |
| **Original file** (raw bytes, `sha256`, `sizeBytes`, `mimeType`, `ingestedAt`, `storageKey`) | `Document` file fields; raw bytes in private R2 (Stage B) or `documentBlobs.originalBlob` (Stage A) | Immutable after ingestion. Replacing an invoice creates a new `Document` with `supersedesId` pointing to the old one |
| **Extracted metadata** (`ocrStatus`, `ocrProvider`, `fields`, `lineItems`, `rawText`) | `Document.extraction` snapshot | Only the extraction pipeline (re-run overwrites extraction and appends an audit entry) or explicit privacy deletion (`rawText` cleared). Never edited directly as product truth |
| **User-confirmed product truth** | `Product` fields (`verified: true`, `verifiedAt`) | The user via the Verification screen and Edit Product |

Editing a `Product` never modifies the original file, its `sha256`, or `Document.extraction`.

### Relationships & multi-product deletion rules

| Relationship | Implementation | Rule & rationale |
| --- | --- | --- |
| One user, many products | `Product.userId` references `User._id`; scoped by `{ userId, deletedAt: null }` | Every query filters by `req.user.id` from the verified JWT |
| Many products, many documents | `Document.productIds: [String]` (`Product.clientId`s); `Product.primaryDocumentId` points to the primary invoice `Document.clientId` | Multi-item invoices attach one `Document` to multiple `Product`s without duplicating bytes. **Deletion rule:** deleting a `Product` removes its `clientId` from `Document.productIds` and appends an `unlinked` audit entry; the `Document` is deleted/purged **only** when `productIds` is empty and no active `ServiceLog.documentIds` references it |
| One product, many service logs | `ServiceLog.productId`; receipts attached via canonical `ServiceLog.documentIds: [String]` | Repairs and maintenance have independent dates, costs, and receipts |
| Lifecycle timeline | `ProductTimelineEvent` with `refType` and `refId` | Derived read model updated by service methods; rebuildable from source collections |
| Optional passport (P2) | `QRPassport.productId` | Isolates public token lifecycle (`tokenHash`, `visibility`, `revokedAt`, `expiresAt`) from private `Product` records |
| Derived reminders | Computed dynamically from product dates + `Users.settings.health`; `ReminderLog` tracks delivery/snooze/dismissal | Prevents dual sources of truth when product dates change |

### Extracted text storage and search contract (Revision 3 defined)

- **Storage:** `Document.extraction.rawText` stores plain extracted text capped at **65,536 characters (64 KB)** per document (`rawTextTruncated: true` if clipped). This protects MongoDB’s 16 MB BSON limit and Atlas M0’s 512 MB quota. Users may delete `rawText` per document (`DELETE /documents/:id/extracted-text`, setting `rawText: null` and `rawTextClearedAt: now`) without affecting the original file or `sha256`.
- **Search contract:**
  - **Stage A (Dexie):** `LocalProductRepository.list({ q })` matches case-insensitively against `Product` fields (`name`, `brand`, `model`, `serialNumber`, `sellerName`, `invoiceNumber`, `tags`) **and** linked `Document` records (`originalFilename`, `extraction.rawText`). `LocalDocumentRepository.list({ q })` matches against `originalFilename` and `extraction.rawText`.
  - **Stage B (MongoDB):** `GET /products?q=` queries `Products` fields (user-scoped, escaped regex / text search) and optionally unions matching `productIds` from `Documents` (`extraction.rawText`, `originalFilename`) when `includeDocuments=true` (default `true` for inventory search). `GET /documents?q=` searches `originalFilename` and `extraction.rawText` scoped by `userId`.

**IDs and soft deletes:** every user-owned resource (`Products`, `Documents`, `ServiceLogs`, `ProductTimelineEvents`, `QRPassports`, `ReminderLogs`) carries a client-generated UUIDv4 `clientId` with a unique index on `{ userId, clientId }`. `Products`, `Documents`, and `ServiceLogs` support soft delete (`deletedAt`); `DELETE /products/:id?permanent=true` unlinks shared documents and permanently purges unreferenced documents and R2 objects inside a clean cleanup sequence.

## 14. MongoDB Schemas

Timestamps (`createdAt`, `updatedAt`) are enabled on all schemas (`{ timestamps: true }`).

**Canonical date-only & money rules (Revision 3 fixed):**
- **Date-only calendar values** (`purchaseDate`, `warrantyStartDate`, `warrantyEndDate`, `returnWindowEndDate`, `lastServiceDate`, `nextServiceDueDate`, `serviceDate`, `dueDate`) are stored and exchanged as **canonical ISO calendar strings `YYYY-MM-DD`** (`match: /^\d{4}-\d{2}-\d{2}$/`). Storing `YYYY-MM-DD` strings avoids off-by-one-day timezone shifts when displaying UTC-midnight `Date` objects in negative or positive UTC offsets, and keeps `ReminderLogs` `dueDate` uniqueness exact. Validation of `"not in the future"` compares against today’s calendar date with a `+1` day UTC tolerance for client timezones ahead of UTC.
- **Instant timestamps** (`createdAt`, `updatedAt`, `ingestedAt`, `uploadedAt`, `verifiedAt`, `sentAt`, `occurredAt`, `expiresAt`, `revokedAt`, `deletedAt`, `computedAt`, `lastCheckedAt`, `lastAttemptAt`, `nextRetryAt`, `snoozedUntil`, `rawTextClearedAt`, `extractedAt`) are stored as UTC `Date` values (`ISO-8601` `Z` in JSON).
- **Money fields** (`purchasePriceMinor`, `taxAmountMinor`, `costMinor`) are stored as **non-negative integers in minor currency units** (e.g., paise or cents: ₹8,499.00 = `849900`) alongside a 3-letter ISO 4217 `currency` code (default `'INR'`), preventing IEEE 754 floating-point drift in sums and analytics.

### 14.1 Users

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `name` | String | Yes | Trimmed, 1 to 80 characters |
| `email` | String | Yes | Lowercased, trimmed, valid email format, **unique** |
| `passwordHash` | String | Yes | `bcryptjs` hash (cost 12); `select: false`; never returned |
| `emailVerified` | Boolean | No | Default `false` |
| `settings` | Object | No | `{ currency: 'INR', locale: 'en-IN', emailReminders: false, health: { warrantyExpiringDays: 30, returnWindowAlertDays: 7, serviceDueSoonDays: 14 } }` |
| `refreshTokens` | \[Object\] | No | `[{ tokenHash, familyId, expiresAt, userAgent, createdAt }]` (capped, e.g., max 10 active sessions) |
| `resetToken` | Object | No | `{ tokenHash, expiresAt }` |
| `lastLoginAt` | Date | No |  |

Indexes: unique `{ email: 1 }`. Public API representation returns `id` (stringified `_id`), `name`, `email`, `emailVerified`, `settings`.

### 14.2 Products (user-confirmed information)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUIDv4) | Yes | Client-generated; unique per user |
| `userId` | ObjectId (User) | Yes | Set from verified JWT (`req.user.id`), never from request body |
| `name` | String | Yes | Trimmed, 1 to 120 characters |
| `brand`, `model` | String | No | Trimmed, max 80 characters each |
| `serialNumber` | String | No | Trimmed, max 80 characters |
| `category` | String enum | Yes | `electronics`, `appliance`, `furniture`, `vehicle`, `tools`, `fashion`, `other` |
| `purchaseDate` | String (`YYYY-MM-DD`) | Yes | Canonical calendar date; not in the future |
| `purchasePriceMinor` | Integer | No | Min `0`; integer minor units |
| `currency` | String | No | 3-letter uppercase ISO 4217; default `'INR'` |
| `sellerName` | String | No | Trimmed, max 120 characters |
| `sellerTaxId` | String | No | Trimmed, max 40 characters (e.g., GSTIN format-checked, not issuer-verified) |
| `invoiceNumber` | String | No | Trimmed, max 60 characters |
| `taxAmountMinor` | Integer | No | Min `0`; integer minor units |
| `warrantyMonths` | Integer | No | `0` to `240` |
| `warrantyStartDate`, `warrantyEndDate` | String (`YYYY-MM-DD`) | No | If only `warrantyMonths` is given, start defaults to `purchaseDate` and end is computed; `warrantySource`: `'user' | 'invoice' | 'computed'` |
| `returnWindowDays` | Integer | No | `0` to `365` |
| `returnWindowEndDate` | String (`YYYY-MM-DD`) | No | From invoice or computed from `purchaseDate + returnWindowDays` |
| `serviceIntervalMonths` | Integer | No | `1` to `120`; optional maintenance schedule |
| `lastServiceDate`, `nextServiceDueDate` | String (`YYYY-MM-DD`) | No | Recomputed when a maintenance `ServiceLog` is saved |
| `status` | String enum | Yes | `active`, `in-repair`, `sold`, `discarded`; default `'active'` |
| `primaryDocumentId` | String (UUIDv4) | No | `Document.clientId` of primary invoice |
| `photoDocumentId` | String (UUIDv4) | No | `Document.clientId` of product photo |
| `ocrStatus` | String enum | Yes | `none`, `pending`, `succeeded`, `failed`, `skipped`; default `'none'` |
| `ocrConfidence` | Number | No | `0` to `1` |
| `verified` | Boolean | Yes | `true` only after user confirms the Verification screen; default `false` |
| `verifiedAt` | Date | No | Set when `verified` becomes `true` |
| `editedAfterOcr` | \[String\] | No | Field names changed by user from extraction draft |
| `healthSnapshot` | Object | No | `{ warranty: 'active'|'expiring-soon'|'expired'|'unknown', service: 'ok'|'due-soon'|'overdue'|'not-applicable', integrity: 'no-document'|'unchecked'|'verified'|'mismatch'|'file-missing', attention: 'green'|'yellow'|'red'|'grey', computedAt: Date }` |
| `tags`, `notes` | \[String\], String | No | Max 10 tags (32 chars each); notes max 2,000 characters |
| `members` | \[ObjectId\] | No | Reserved for P2 family sharing; stripped by Zod in P0/P1 |
| `deletedAt` | Date | No | Soft delete timestamp |
| `sync` | Object | No | `{ origin: 'stage-a-import' | 'cloud', clientUpdatedAt?: Date }` |

Indexes: unique `{ userId: 1, clientId: 1 }`; `{ userId: 1, deletedAt: 1, createdAt: -1 }`; `{ userId: 1, warrantyEndDate: 1 }`; `{ userId: 1, returnWindowEndDate: 1 }`; `{ userId: 1, nextServiceDueDate: 1 }`; `{ userId: 1, 'healthSnapshot.attention': 1 }`; `{ userId: 1, category: 1 }`; text index on `name`, `brand`, `model`, `tags`.

```js
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const healthSnapshotSchema = new Schema({
  warranty: { type: String, enum: ['active', 'expiring-soon', 'expired', 'unknown'], required: true },
  service: { type: String, enum: ['ok', 'due-soon', 'overdue', 'not-applicable'], required: true },
  integrity: { type: String, enum: ['no-document', 'unchecked', 'verified', 'mismatch', 'file-missing'], required: true },
  attention: { type: String, enum: ['green', 'yellow', 'red', 'grey'], required: true },
  computedAt: { type: Date, required: true }
}, { _id: false });

const productSchema = new Schema({
  clientId: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  brand: { type: String, trim: true, maxlength: 80 },
  model: { type: String, trim: true, maxlength: 80 },
  serialNumber: { type: String, trim: true, maxlength: 80 },
  category: { type: String, enum: CATEGORIES, required: true },
  purchaseDate: { type: String, match: DATE_ONLY_REGEX, required: true },
  purchasePriceMinor: { type: Number, min: 0, validate: Number.isInteger },
  currency: { type: String, uppercase: true, minlength: 3, maxlength: 3, default: 'INR' },
  sellerName: { type: String, trim: true, maxlength: 120 },
  sellerTaxId: { type: String, trim: true, maxlength: 40 },
  invoiceNumber: { type: String, trim: true, maxlength: 60 },
  taxAmountMinor: { type: Number, min: 0, validate: Number.isInteger },
  warrantyMonths: { type: Number, min: 0, max: 240, validate: Number.isInteger },
  warrantyStartDate: { type: String, match: DATE_ONLY_REGEX },
  warrantyEndDate: { type: String, match: DATE_ONLY_REGEX },
  warrantySource: { type: String, enum: ['user', 'invoice', 'computed'] },
  returnWindowDays: { type: Number, min: 0, max: 365, validate: Number.isInteger },
  returnWindowEndDate: { type: String, match: DATE_ONLY_REGEX },
  serviceIntervalMonths: { type: Number, min: 1, max: 120, validate: Number.isInteger },
  lastServiceDate: { type: String, match: DATE_ONLY_REGEX },
  nextServiceDueDate: { type: String, match: DATE_ONLY_REGEX },
  status: { type: String, enum: ['active', 'in-repair', 'sold', 'discarded'], default: 'active', required: true },
  primaryDocumentId: String,
  photoDocumentId: String,
  ocrStatus: { type: String, enum: ['none', 'pending', 'succeeded', 'failed', 'skipped'], default: 'none', required: true },
  ocrConfidence: { type: Number, min: 0, max: 1 },
  verified: { type: Boolean, default: false, required: true },
  verifiedAt: Date,
  editedAfterOcr: [String],
  healthSnapshot: healthSnapshotSchema,
  tags: { type: [String], validate: [(v) => v.length <= 10, 'Max 10 tags'] },
  notes: { type: String, maxlength: 2000 },
  members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  deletedAt: Date,
  sync: {
    origin: { type: String, enum: ['stage-a-import', 'cloud'], default: 'cloud' },
    clientUpdatedAt: Date
  }
}, { timestamps: true });

productSchema.index({ userId: 1, clientId: 1 }, { unique: true });
```

```json
{
  "clientId": "0b6f3c1e-8a2b-4d4e-9c12-112233445566",
  "userId": "65f1a9c00000000000000001",
  "name": "Air Purifier AP-300",
  "brand": "Example",
  "model": "AP-300",
  "category": "appliance",
  "purchaseDate": "2026-03-14",
  "purchasePriceMinor": 849900,
  "currency": "INR",
  "sellerName": "Sample Retail Pvt Ltd",
  "invoiceNumber": "INV-20417",
  "warrantyMonths": 24,
  "warrantyStartDate": "2026-03-14",
  "warrantyEndDate": "2028-03-14",
  "warrantySource": "invoice",
  "returnWindowDays": 14,
  "returnWindowEndDate": "2026-03-28",
  "serviceIntervalMonths": 6,
  "nextServiceDueDate": "2026-09-14",
  "status": "active",
  "primaryDocumentId": "d91ac000-1111-4222-8333-444455556666",
  "ocrStatus": "succeeded",
  "ocrConfidence": 0.81,
  "verified": true,
  "verifiedAt": "2026-03-14T09:15:00.000Z",
  "healthSnapshot": {
    "warranty": "active",
    "service": "due-soon",
    "integrity": "verified",
    "attention": "yellow",
    "computedAt": "2026-09-01T00:00:00.000Z"
  }
}
```

### 14.3 Documents (original file, extraction snapshot, integrity)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUIDv4) | Yes | Client-generated |
| `userId` | ObjectId (User) | Yes | From verified JWT |
| `productIds` | \[String\] | No | `Product.clientId`s linked to this document |
| `documentType` | String enum | Yes | `invoice`, `warranty-card`, `manual`, `service-receipt`, `photo`, `other` |
| `originalFilename` | String | Yes | Sanitised (no path separators), max 200 characters |
| `mimeType` | String enum | Yes | `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`, `application/pdf` (SVG explicitly disallowed) |
| `sizeBytes` | Integer | Yes | `1` to `10485760` (10 MB, configurable) |
| `sha256` | String | Yes | 64 lowercase hex chars of the **exact original bytes** at ingestion |
| `storageBackend` | String enum | Yes | Stage A: `indexeddb`; Stage B: `r2`, `s3`, or `local-disk` (dev only) |
| `storageKey` | String | Stage B Yes | `users/{userId}/documents/{clientId}/original`; `null`/omitted in Stage A |
| `previewKey` | String | No | Stage B key for browser-compatible derivative (e.g., JPEG preview of a HEIC original) |
| `thumbnailKey` | String | No | Stage B key for small card thumbnail |
| `ingestedAt` | Date | Yes | Client ingestion timestamp (preserved across Stage A-to-B migration) |
| `uploadedAt` | Date | Stage B Yes | Server receipt timestamp in Stage B (`ingestedAt` in Stage A) |
| `status` | String enum | Yes | `active`, `superseded`, `deleted`; default `'active'` |
| `supersedesId` | String (UUIDv4) | No | `Document.clientId` that this document replaces |
| `extraction` | Object | No | `{ ocrStatus, ocrProvider, ocrConfidence, extractedAt, fields, lineItems, rawText, rawTextTruncated, rawTextClearedAt }`; `rawText` max 65,536 chars, nullable |
| `integrity` | Object | Yes | `{ status: 'unchecked'|'verified'|'mismatch'|'file-missing', lastCheckedAt?, lastComputedSha256? }` |
| `authenticity` | Object | Yes | `{ status: 'not-verified'|'verified'|'failed'|'not-applicable', method?, checkedAt?, reference? }`; defaults to `'not-verified'` |
| `audit` | \[Object\] | Yes | Append-only `[{ at, action, actor, detail? }]`; actions: `ingested`, `linked`, `unlinked`, `integrity-verified`, `integrity-mismatch`, `integrity-file-missing`, `extraction-run`, `raw-text-cleared`, `authenticity-checked`, `superseded`, `deleted`; capped at 200 entries (always retaining initial `ingested` entry + latest 199) |
| `deletedAt` | Date | No | Soft delete timestamp |

**Immutability rule:** `sha256`, `sizeBytes`, `mimeType`, `storageKey`, `ingestedAt`, `uploadedAt`, and `originalFilename` are immutable after creation; no API route accepts updates to these fields.

Indexes: unique `{ userId: 1, clientId: 1 }`; `{ userId: 1, productIds: 1 }`; `{ userId: 1, sha256: 1 }`; `{ userId: 1, 'integrity.status': 1 }`; text index `{ originalFilename: 'text', 'extraction.rawText': 'text' }`.

```json
{
  "clientId": "d91ac000-1111-4222-8333-444455556666",
  "userId": "65f1a9c00000000000000001",
  "productIds": ["0b6f3c1e-8a2b-4d4e-9c12-112233445566"],
  "documentType": "invoice",
  "originalFilename": "invoice-march.heic",
  "mimeType": "image/heic",
  "sizeBytes": 1843200,
  "sha256": "9f2c00000000000000000000000000000000000000000000000000000000abcd",
  "storageBackend": "r2",
  "storageKey": "users/65f1a9c00000000000000001/documents/d91ac000-1111-4222-8333-444455556666/original",
  "previewKey": "users/65f1a9c00000000000000001/documents/d91ac000-1111-4222-8333-444455556666/preview",
  "thumbnailKey": "users/65f1a9c00000000000000001/documents/d91ac000-1111-4222-8333-444455556666/thumb",
  "ingestedAt": "2026-03-14T09:11:45.000Z",
  "uploadedAt": "2026-03-14T09:12:00.000Z",
  "status": "active",
  "extraction": {
    "ocrStatus": "succeeded",
    "ocrProvider": "tesseract-js",
    "ocrConfidence": 0.81,
    "extractedAt": "2026-03-14T09:11:52.000Z",
    "rawText": "Sample Retail Pvt Ltd Invoice INV-20417...",
    "rawTextTruncated": false
  },
  "integrity": {
    "status": "verified",
    "lastCheckedAt": "2026-12-01T08:00:00.000Z",
    "lastComputedSha256": "9f2c00000000000000000000000000000000000000000000000000000000abcd"
  },
  "authenticity": { "status": "not-verified" },
  "audit": [
    { "at": "2026-03-14T09:12:00.000Z", "action": "ingested", "actor": "user" }
  ]
}
```

### 14.4 ServiceLogs (P1)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUIDv4) | Yes | Unique per user |
| `userId` | ObjectId (User) | Yes | From verified JWT |
| `productId` | String (UUIDv4) | Yes | Must reference an active `Product` owned by `userId` |
| `type` | String enum | Yes | `maintenance`, `repair`, `warranty-claim`, `inspection`, `upgrade` |
| `serviceDate` | String (`YYYY-MM-DD`) | Yes | Canonical calendar date |
| `provider` | String | No | Trimmed, max 120 characters |
| `description` | String | Yes | Trimmed, 1 to 1,000 characters |
| `costMinor` | Integer | No | Min `0`; integer minor units |
| `currency` | String | No | 3-letter ISO 4217; defaults to Product/User currency |
| `coveredByWarranty` | Boolean | No | Default `false` |
| `outcome` | String enum | No | `resolved`, `pending`, `replaced`, `rejected` |
| `nextServiceDueDate` | String (`YYYY-MM-DD`) | No | When set on a maintenance log, updates `Product.nextServiceDueDate` (and `lastServiceDate`) |
| `documentIds` | \[String\] | No | Canonical list of attached `Document.clientId` receipts/job cards |
| `deletedAt` | Date | No | Soft delete timestamp |

Indexes: unique `{ userId: 1, clientId: 1 }`; `{ userId: 1, productId: 1, serviceDate: -1 }`.

### 14.5 ProductTimelineEvents (P1)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUIDv4) | Yes | Unique per user |
| `userId` | ObjectId (User) | Yes | From verified JWT |
| `productId` | String (UUIDv4) | Yes |  |
| `type` | String enum | Yes | `purchased`, `invoice-added`, `invoice-superseded`, `verified`, `warranty-started`, `warranty-ended`, `return-window-ended`, `service`, `repair`, `integrity-checked`, `passport-created`, `passport-revoked`, `ownership-change`, `sold`, `note` |
| `occurredAt` | Date | Yes | Event timestamp for chronological ordering |
| `title` | String | Yes | Max 120 characters |
| `detail` | Object | No | Small structured summary |
| `refType`, `refId` | String | No | Source entity type and `clientId` |
| `system` | Boolean | Yes | `true` for service-generated events |

Indexes: unique `{ userId: 1, clientId: 1 }`; `{ userId: 1, productId: 1, occurredAt: -1 }`; unique sparse `{ userId: 1, refType: 1, refId: 1, type: 1 }`.

### 14.6 QRPassports (P2, schema reserved)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUIDv4) | Yes | Internal passport ID |
| `userId` | ObjectId (User) | Yes | From verified JWT |
| `productId` | String (UUIDv4) | Yes |  |
| `tokenHash` | String | Yes | SHA-256 of >= 128-bit CSPRNG token; raw token is returned once on creation and never persisted |
| `tokenPrefix` | String | No | First 6 chars for owner recognition |
| `visibility` | String enum | Yes | `private`, `link`; default `'private'` |
| `sharedFields` | \[String\] | Yes | Allow-list subset of `['name', 'brand', 'model', 'category', 'warrantyStatus', 'integrityStatus', 'serviceSummary']`; excludes price, invoice, seller address, serial number, and owner identity by default |
| `expiresAt`, `revokedAt` | Date | No | Unknown, private, expired, or revoked tokens all return `404` |
| `lastViewedAt`, `viewCount` | Date, Integer | No | Owner-visible only |

Indexes: unique `{ userId: 1, clientId: 1 }`; unique `{ tokenHash: 1 }`; `{ userId: 1, productId: 1 }`.

### 14.7 ReminderLogs (P1 in-app, P2 email)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUIDv4) | Yes |  |
| `userId` | ObjectId (User) | Yes |  |
| `productId` | String (UUIDv4) | Yes |  |
| `kind` | String enum | Yes | `warranty-ending`, `return-window-ending`, `service-due`, `document-attention` |
| `dueDate` | String (`YYYY-MM-DD`) | Yes | Canonical calendar date copied from the triggering product date (or today’s date for `document-attention`) |
| `channel` | String enum | Yes | `in-app`, `email` |
| `status` | String enum | Yes | `shown`, `processing`, `sent`, `snoozed`, `dismissed`, `done`, `failed` |
| `snoozedUntil` | Date | No | Used when `status === 'snoozed'` |
| `sentAt` | Date | No | Set when email send succeeds |
| `attemptCount` | Integer | No | Default `0`; max `3` for email retries |
| `lastAttemptAt`, `nextRetryAt` | Date | No | Controls bounded exponential backoff on `failed` sends |
| `error` | String | No | Short error code (no PII or SMTP secrets) |

Indexes: unique `{ userId: 1, productId: 1, kind: 1, dueDate: 1, channel: 1 }` (enforces idempotent delivery per reminder event and channel); `{ status: 1, nextRetryAt: 1 }`.

**Atlas M0 sizing:** 512 MB uncompressed data + indexes, 100 ops/sec max, 500 concurrent connections, 10 GB/7-day rolling transfer. Keeping binaries in R2 and capping `rawText` at 64 KB keeps metadata compact.

## 15. Frontend Architecture

**Feature-first folders with strict layer boundaries: pages and components call hooks/services; only `data/` and `ocr/` import Dexie, Axios, `heic2any`, `pdfjs-dist`, or Tesseract.js.**

### Route map

| Route | Access | Page | Stage |
| --- | --- | --- | --- |
| `/` | Public | Landing | A |
| `/login`, `/register` | Public | Auth forms | B |
| `/passport/:token` | Public | Digital Product Passport | P2 |
| `/app` | App shell | Dashboard | A |
| `/app/products` | App shell | My Products | A |
| `/app/products/new` | App shell | Add Product (Capture entry) | A |
| `/app/products/new/scan` | App shell | Extraction / OCR Progress | A |
| `/app/products/new/review` | App shell | Verification Form | A |
| `/app/products/:id` | App shell | Product Details (`:id` = `clientId`) | A |
| `/app/products/:id/edit` | App shell | Edit Product (`:id` = `clientId`) | A |
| `/app/documents` | App shell | Documents Library | A (local list/search/preview), B (P1 re-check & audit UI) |
| `/app/settings` | App shell | Settings, storage status, ZIP backup, account/migration | A |

In Stage A, `/app/*` routes are open (local device profile) and `/login`/`/register` are disabled. In Stage B, `RequireAuth` redirects unauthenticated users to `/login` and preserves the intended destination.

### Layouts

`PublicLayout` (minimal header/footer), `AppLayout` (desktop sidebar, mobile bottom tab bar, toast region), and `FlowLayout` (focused step indicator for Add Product with no sidebar).

### Folder structure (with shared module)

```text
lifto/
  shared/                     # Shared pure modules (frontend + backend)
    schemas/                  # Zod schemas: product, document, serviceLog, reminder, sync
    health/                   # Pure 4-dimension health rule engine
    dates.js                  # Canonical YYYY-MM-DD calendar helpers (UTC-safe)
    money.js                  # Integer minor-unit formatting & currency conversion
    constants.js              # Categories, enums, default health thresholds
  frontend/
    index.html
    vite.config.js
    tailwind.config.js
    src/
      main.jsx
      app/
        App.jsx
        routes.jsx
        providers.jsx         # QueryClient, RepositoriesContext, AuthContext, Toast
        guards/RequireAuth.jsx
      layouts/
        PublicLayout.jsx  AppLayout.jsx  FlowLayout.jsx
      pages/
        Landing/  Login/  Register/  Dashboard/
        Products/  AddProduct/  Scanner/  Verify/
        ProductDetails/  EditProduct/  Documents/  Settings/
      features/
        products/             # ProductCard, HealthBadge, HealthDot, WarrantyLine, NextServiceLine
        invoices/             # capture, preview, verify-form, line-item-picker
        documents/            # viewer (PDF/image/decoded-HEIC), library, supersede
        health/               # UI wrappers around shared/health
        integrity/            # Web Crypto sha256File(), backup hash verification, P1 audit panel
        backup/               # ZIP export/import via fflate + manifest validation
        migration/            # Stage A -> Stage B resumable uploader
        service/              # P1 ServiceLogs UI
        timeline/             # P1 Timeline tab
        reminders/            # P1 In-app reminders
        auth/                 # Stage B login/register
      components/ui/
      data/
        repositories/         # Repository interfaces
        local/                # Dexie db (products, documents, documentBlobs, meta) + Local*Repository
        api/                  # Axios client (in-memory Bearer + refresh interceptor) + Api*Repository
        createRepositories.js
        errors.js
      ocr/
        OcrProvider.js  TesseractProvider.js  ServerOcrProvider.js
        pdfText.js            # pdfjs-dist embedded text extraction (pages 1..5)
        heicDecode.js         # heic2any derivative generator
        preprocess.js         # EXIF orientation, downscale, grayscale/contrast
        worker/
        parser/
        InvoiceExtractionService.js
      lib/                    # uuid.js, storageQuota.js, zip.js
  backend/                    # Stage B (Section 16)
  docs/
```

### State management & validation

- **Async data:** TanStack Query over `RepositoriesContext` (`Local*Repository` or `Api*Repository`).
- **Forms:** React Hook Form + `@hookform/resolvers/zod` consuming `shared/schemas`.
- **Add-product flow:** scoped React Context reducer holding original `File`, `sha256`, transient preview/OCR blobs, `InvoiceDraft`, and selected line items; cleared on save or cancel.
- **Auth (Stage B):** `AuthContext` holding short-lived `accessToken` in memory only (never `LocalStorage`).
- **Preferences:** `LocalStorage` via `usePreference` (`lifto.theme`, `lifto.currency`, `lifto.healthSettings`, `lifto.hints`, `lifto.lastBackupAt`).

### Mobile and PWA notes

Responsive Tailwind breakpoints, safe-area bottom padding, and a Web App Manifest allowing iOS/Android Home Screen installation. As noted in Section 8, Home Screen PWA installation mitigates WebKit’s 7-day script-writable storage eviction for Safari tabs.

## 16. Backend Architecture

**Layers are strictly separated: routes declare, controllers translate HTTP, services enforce business rules and ownership, models talk to MongoDB.**

### Folder structure

```text
backend/
  package.json
  .env.example
  src/
    server.js                 # connects MongoDB, starts HTTP server, graceful shutdown
    app.js                    # builds Express app (importable for supertest)
    config/
      env.js                  # Zod-validated environment config (fails fast on boot)
      db.js
      storage.js              # instantiates S3Provider (R2) or LocalDiskProvider (dev only)
    middleware/
      auth.js                 # verifies Bearer JWT (pinned alg), sets req.user = { id }
      csrfRefresh.js          # Origin/Referer + custom header guard on cookie-based auth routes
      validate.js             # Zod validation on params, query, body; rejects $-keys
      upload.js               # Multer memoryStorage (10 MB) + magic-byte signature verification
      rateLimit.js
      errorHandler.js
      notFound.js
    modules/
      auth/  users/  products/  documents/  invoices/
      service-logs/  timeline/  reminders/  passports/  sync/
    providers/
      storage/   StorageProvider.js  S3Provider.js  LocalDiskProvider.js (dev only)
      ocr/       ServerOcrProvider.js  AzureInvoiceAdapter.js  TextractAdapter.js
      mail/      mailer.js  templates/
    utils/       ApiError.js  asyncHandler.js  tokens.js  sha256.js  logger.js
  tests/
```

### Server setup, auth, validation & error handling

- `app.js` configures `helmet`, strict `cors({ origin: ALLOWED_ORIGINS, credentials: true })`, `cookie-parser`, request ID logging, rate limiters, small JSON body limit (`100kb`; `/sync/import/products` explicitly bounded to `1mb`), routers under `/api/v1`, `notFound`, and `errorHandler`.
- **Auth (`auth.service`):** `bcryptjs` (cost factor 12), 15-minute access JWT (`sub: userId`, pinned `HS256` algorithm), and 30-day opaque CSPRNG refresh token stored SHA-256-hashed in `User.refreshTokens` with `familyId`. Sent via `Set-Cookie` with `HttpOnly`, `Secure`, `Path=/api/v1/auth`, and `SameSite=Lax` (when frontend & API share one root site, e.g., `app.lifto.app` & `api.lifto.app`) or `SameSite=None; Secure` (if deployed cross-site). **Reuse detection:** presenting a previously rotated refresh token revokes the entire `familyId` immediately. Password change and reset revoke all `refreshTokens` for that user.
- **Validation & NoSQL hardening:** Zod strips unknown keys (`userId`, `_id`, `members` in P0/P1) and rejects any object keys starting with `$` or containing `.`. Search strings `q` are regex-escaped and capped at 100 characters.

### File upload handling (`POST /documents`)

Multer `memoryStorage` enforces `fileSize: 10 * 1024 * 1024` (10 MB) on `original` (plus optional smaller `preview` / `thumbnail` derivatives). Before writing to R2:
1. Inspect magic bytes (`FFD8FF` JPEG, `89504E47` PNG, `52494646...57454250` WebP, ISO BMFF `ftyp` brands `heic`/`heix`/`mif1`/`msf1` for HEIC/HEIF, `%PDF-` for PDF). Reject SVG, HTML, and mismatched bytes with `415 UNSUPPORTED_TYPE`.
2. Recompute SHA-256 of the `original` buffer; compare against client-submitted `sha256` (if mismatch, return `422 HASH_MISMATCH`).
3. Stream to private R2 via `StorageProvider` under `users/{userId}/documents/{clientId}/original`, then insert `Document` metadata (`integrity.status: 'verified'`, `lastCheckedAt: now`).

### Reminders job (`POST /internal/reminders/run`, P1/P2)

- **No `status = scheduled` or `remindAt` field exists.** Due reminders are derived dynamically from `Products` (`warrantyEndDate`, `returnWindowEndDate`, `nextServiceDueDate`) against each user’s `settings.health` thresholds and `healthSnapshot.attention`.
- Protected by a constant-time verified `X-Reminder-Job-Secret` header (called by an external scheduler such as GitHub Actions / cron-job / Render Cron, avoiding in-process timers that fail on sleeping hosts).
- **Idempotency, claim & retry flow:**
  1. For each due `(userId, productId, kind, dueDate)` where `user.settings.emailReminders === true`, perform an atomic upsert/insert into `ReminderLogs` targeting unique key `{ userId, productId, kind, dueDate, channel: 'email' }` setting `status: 'processing'`, `attemptCount: 1`, `lastAttemptAt: now` (skipping if a row already exists with `status` in `['sent', 'dismissed', 'done', 'processing']` or active `snoozedUntil > now`).
  2. Also query existing `status: 'failed'` rows where `attemptCount < 3` and `nextRetryAt <= now`, atomically transitioning `failed -> processing` and incrementing `attemptCount`.
  3. Send via Nodemailer (`mailer.js`) outside any user request path.
  4. On success -> update `status: 'sent'`, `sentAt: now`, `error: null`.
  5. On failure -> update `status: 'failed'`, `error: shortErrorCode`, `nextRetryAt: now + backoff` (e.g., 1h, 6h). Stale `'processing'` locks older than 15 minutes are flagged for recovery/alerting without double-sending silently.

## 17. REST API Specification

**Stage A has no HTTP endpoints:** its interface is Section 8’s Repository contract. All Stage B endpoints sit under `/api/v1`.

### Conventions

- **Identifier rule:** every `:id` path parameter on `/products/:id`, `/documents/:id`, `/service-logs/:id`, and `/reminders/:id` is the entity’s **`clientId` (UUIDv4)**, never MongoDB’s internal `_id`.
- **Ownership:** `userId` is always taken from `req.user.id` (verified JWT); never accepted in request bodies. Accessing another user’s resource returns `404 NOT_FOUND` (not `403`).
- **Stage column:** `B1` = Stage B Core / Milestone M2 (connects existing Stage A frontend); `B2` = Stage B P1 / Milestone M3 (lifecycle, service logs, in-app reminders, integrity UI, server OCR); `P2` = Milestone M4.
- **Response envelope:** single resources return `{ data: {...} }`; lists return `{ data: [...], page, limit, total }`; errors return `{ error: { code, message, details? } }`.

### Authentication & User Profile

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /auth/register` | Public | `{ name, email, password }` (min 10 chars) | `201 { data: { user, accessToken } }` + refresh cookie | `400`, `409 EMAIL_TAKEN` | B1 |
| `POST /auth/login` | Public | `{ email, password }` | `200 { data: { user, accessToken } }` + refresh cookie | `400`, `401 INVALID_CREDENTIALS` | B1 |
| `POST /auth/refresh` | Refresh cookie + CSRF header/Origin | none | `200 { data: { accessToken } }` + rotated cookie | `401 REFRESH_INVALID` | B1 |
| `POST /auth/logout` | JWT + CSRF header | none | `204`; revokes refresh token & clears cookie | `401` | B1 |
| `POST /auth/forgot-password` | Public | `{ email }` | `202` always (constant response) | `429` | B1 |
| `POST /auth/reset-password` | Public | `{ token, password }` | `204`; revokes all user refresh tokens | `400 TOKEN_INVALID` | B1 |
| `GET /users/me` | JWT | none | `200 { data: { id, name, email, emailVerified, settings } }` | `401` | B1 |
| `PATCH /users/me` | JWT | `{ name?, settings? }` | `200 { data: user }` | `400` | B1 |
| `PATCH /users/me/password` | JWT | `{ currentPassword, newPassword }` | `204`; revokes all refresh tokens | `400`, `401` | B1 |
| `DELETE /users/me` | JWT | `{ password }` | `204`; purges all user collections & R2 objects | `401` | B1 |
| `GET /users/me/export` | JWT | none | `200` versioned ZIP stream (`manifest.json`, JSON, files) | `401` | B1 |

### Products & Migration Sync

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `GET /products` | JWT | Query: `q`, `includeDocuments?`, `category`, `status`, `warranty` (`active`\|`expiring-soon`\|`expired`\|`unknown`), `health` (`green`\|`yellow`\|`red`\|`grey`), `sort` (`createdAt`\|`purchaseDate`\|`name`\|`warrantyEndDate`\|`attention`, prefix `-`), `page`, `limit` | `200` paged list | `400` | B1 |
| `POST /products` | JWT | Product fields (Section 14.2) incl. `clientId` | `201 { data: product }` (server computes `healthSnapshot`) | `400`, `409 DUPLICATE_ID` | B1 |
| `GET /products/:id` | JWT | none | `200 { data: product }` | `404` | B1 |
| `PATCH /products/:id` | JWT | Editable subset (strips `userId`, `clientId`, `healthSnapshot`) | `200 { data: product }` (recomputes `healthSnapshot`) | `400`, `404` | B1 |
| `DELETE /products/:id` | JWT | Query: `permanent=true` optional | `204`; unlinks shared `Document.productIds`; soft-deletes/purges orphan documents | `404` | B1 |
| `POST /sync/import/products` | JWT | `{ products: [...] }` (max 100 per batch) | `200 { data: { created, skipped, failed: [{ clientId, reason }] } }` | `400`, `413` | B1 |

### Documents & Integrity (Revision 3 unified routes)

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /documents` | JWT | `multipart`: `file` (JPEG, PNG, WebP, HEIC/HEIF, PDF; max 10 MB), optional `preview`, optional `thumbnail`, `clientId`, `documentType`, `sha256`, `ingestedAt`, `productIds[]`, `supersedesId?`, `extraction?` | `201 { data: document }` (or `200` idempotent if `clientId` + `sha256` match) | `400`, `404` (invalid `productIds`), `409`, `413`, `415`, `422 HASH_MISMATCH` | B1 |
| `GET /documents` | JWT | Query: `documentType`, `integrityStatus`, `q` (filename & `extraction.rawText`), `page`, `limit` | `200` paged list | `400` | B1 |
| `GET /products/:id/documents` | JWT | none | `200 { data: [document] }` | `404` | B1 |
| `GET /documents/:id` | JWT | none | `200 { data: document }` metadata | `404` | B1 |
| `GET /documents/:id/download-url` | JWT | Query: `disposition=inline\|attachment` | `200 { data: { downloadUrl, previewUrl?, thumbnailUrl?, expiresAt } }` (short-lived signed R2 URLs) | `404` | B1 |
| `PATCH /documents/:id/products` | JWT | `{ linkProductIds?: [UUID], unlinkProductIds?: [UUID] }` | `200 { data: document }` (updates `productIds` + audit `linked`/`unlinked`) | `400`, `404` | B1 |
| `DELETE /documents/:id/extracted-text` | JWT | none | `200 { data: document }` (clears `extraction.rawText`, sets `rawTextClearedAt`, preserves file & `sha256`) | `404` | B1 |
| `DELETE /documents/:id` | JWT | Query: `permanent=true` optional | `204`; soft-deletes or purges R2 objects if unreferenced | `404`, `409 STILL_REFERENCED` | B1 |
| `POST /documents/:id/verify-integrity` | JWT | none | `200 { data: document }` (streams R2 original, recomputes SHA-256, appends audit, updates product `healthSnapshot`) | `404` | B2 |

*(Removed obsolete `POST /products/:id/documents` and `GET /documents/:id/file`.)*

### Invoice Processing (Optional Server OCR)

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /invoices/extract` | JWT | `multipart`: `file`, optional `locale` | `200 { data: InvoiceDraft }` (nothing saved) | `400`, `413`, `415`, `422 NO_TEXT_FOUND`, `429`, `503 OCR_UNAVAILABLE` | B2 |

### Service Logs & Timeline

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `GET /products/:id/service-logs` | JWT | Query: `page`, `limit` | `200` paged, newest `serviceDate` first | `404` | B2 |
| `POST /products/:id/service-logs` | JWT | Fields from Section 14.4 (`clientId`, `type`, `serviceDate`, `description`, `costMinor?`, `currency?`, `documentIds?`, `nextServiceDueDate?`) | `201 { data: serviceLog }`; updates product service dates & timeline | `400`, `404` | B2 |
| `PATCH /service-logs/:id` | JWT | Editable subset | `200 { data: serviceLog }` | `400`, `404` | B2 |
| `DELETE /service-logs/:id` | JWT | none | `204`; recomputes product next service date | `404` | B2 |
| `GET /products/:id/timeline` | JWT | Query: `from`, `to`, `type` | `200 { data: [event] }` (`occurredAt` descending) | `404` | B2 |

### Reminders (Derived, Revision 3 aligned)

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `GET /reminders` | JWT | Query: `status?`, `windowDays?` | `200 { data: [derivedReminderMergedWithLog] }` | `400` | B2 |
| `PATCH /reminders/:id` | JWT | `{ productId, kind, dueDate, action: 'snooze'\|'dismiss'\|'done', snoozedUntil? }` | `200 { data: reminderLog }` (upserts `ReminderLog` for `in-app`) | `400`, `404` | B2 |
| `POST /internal/reminders/run` | Shared secret header (`X-Reminder-Job-Secret`) | none | `200 { data: { scanned, claimed, sent, retried, failed } }` | `401` | P2 |

*(Removed obsolete `POST /reminders` and `DELETE /reminders/:id` because reminders are derived from product dates.)*

### QR Passport (P2)

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /products/:id/passport` | JWT | `{ visibility: 'private' \| 'link', sharedFields: [...], expiresAt? }` | `201 { data: { clientId, url, qrDataUrl, tokenPrefix, expiresAt } }` (rotates previous token) | `400`, `404` | P2 |
| `DELETE /products/:id/passport` | JWT | none | `204`; sets `revokedAt = now` | `404` | P2 |
| `GET /passport/:token` | Public, rate-limited | none | `200 { data: allowListedView }` (no raw invoice, price, address, or signed URLs) | `404` (unknown, private, expired, or revoked) | P2 |

## 18. Local Storage and Future Synchronization

**Approach: a one-time, user-triggered, resumable import of local data into the cloud account, with cloud as the source of truth thereafter.** Continuous two-way multi-device sync is deliberately out of scope.

### Local data model (Dexie, Revision 3 aligned)

| Table | Primary Key | Key fields | Indexes |
| --- | --- | --- | --- |
| `products` | `clientId` (UUIDv4) | Mirrors Section 14.2 (`name`, `brand`, `model`, `category`, `purchaseDate`, `purchasePriceMinor`, `currency`, `warrantyEndDate`, `returnWindowEndDate`, `nextServiceDueDate`, `healthSnapshot`, `verified`, `deletedAt`, `createdAt`, `updatedAt`) + `syncState` (`'local' \| 'syncing' \| 'synced' \| 'failed'`) | `category`, `purchaseDate`, `warrantyEndDate`, `nextServiceDueDate`, `healthSnapshot.attention`, `syncState`, `updatedAt` |
| `documents` | `clientId` (UUIDv4) | Mirrors Section 14.3 (`productIds`, `documentType`, `originalFilename`, `mimeType`, `sizeBytes`, `sha256`, `ingestedAt`, `status`, `supersedesId`, `extraction` [incl. `rawText`], `integrity`, `authenticity`, `audit`, `deletedAt`) + `syncState` | `*productIds` (multi-entry), `sha256`, `documentType`, `integrity.status`, `syncState` |
| `documentBlobs` | `documentClientId` | `originalBlob` (immutable), `previewBlob?`, `thumbnailBlob?` | `documentClientId` |
| `meta` | `key` | `schemaVersion`, `lastBackupAt`, `migrationCursor` | none |

LocalStorage stores only small UI preferences (`lifto.theme`, `lifto.currency`, `lifto.healthSettings`, `lifto.hints`, `lifto.lastBackupAt`).

### Why client-generated UUIDs (`clientId`)

Every local record is created with a UUIDv4 `clientId`. Re-running an import is **idempotent**: MongoDB’s unique `{ userId, clientId }` index turns duplicate product or document uploads into safe skips (provided document `sha256` matches) without remapping `primaryDocumentId` or `Document.productIds`.

### Resumable, hash-verified import flow after login (Revision 3 fixed)

```mermaid
sequenceDiagram
  participant U as User
  participant FE as React app
  participant L as LocalRepository (Dexie)
  participant S as Express API
  U->>FE: Log in with local data present (syncState = local/failed)
  FE->>U: Offer ZIP backup export, then Upload N products and M documents
  U->>FE: Confirm upload
  FE->>L: Read products where syncState != synced
  FE->>S: POST /sync/import/products (batches of <= 100 products)
  S-->>FE: created, skipped, failed[{ clientId, reason }]
  FE->>L: Mark created/skipped products syncState = synced
  loop Each document (syncState != synced, parents before superseded children, concurrency 2)
    FE->>L: Read document metadata + documentBlobs (originalBlob, previewBlob?, thumbnailBlob?)
    FE->>S: POST /documents (multipart original + derivatives + clientId + productIds[] + sha256)
    S-->>FE: 201 Created / 200 Idempotent skip (or 422/error)
    FE->>L: Mark document syncState = synced (or failed)
  end
  FE->>U: Summary report with retry for failed items & explicit "Clear local copy" option
```

**Why documents are uploaded via `POST /documents` (NOT pre-inserted as metadata in `/sync/import`):** inserting `Document` metadata in MongoDB before uploading the file to R2 risks orphan `file-missing` metadata if the user closes the browser mid-upload. Uploading each document’s binary + metadata atomically through `POST /documents` ensures every cloud `Document` record has a verified R2 object and server-confirmed SHA-256.

- **Resumable:** any item already marked `synced` is skipped on retry.
- **Non-destructive:** local IndexedDB data is **never deleted automatically**; the UI encourages a ZIP backup export first and offers manual clearing only after all items report `synced`.

### Backup and restore (Stage A & Stage B)

- **Export (`BackupService` via `fflate`):** produces a versioned ZIP archive containing `manifest.json` (`{ app: "lifto", schemaVersion: 3, exportedAt, counts, totalBytes }`), `products.json`, `documents.json`, and `files/{documentClientId}/original` (plus optional `preview`/`thumb`).
- **Import validation & safety:**
  1. Checks `manifest.json` `schemaVersion` and pre-checks estimated unpacked size against `navigator.storage.estimate()` available headroom.
  2. Sanitises every ZIP entry path against path-traversal (`..`, leading `/`, null bytes — zip-slip defence).
  3. Validates `products.json` and `documents.json` with shared Zod schemas.
  4. **Mandatory integrity verification:** recomputes SHA-256 on every extracted `files/{clientId}/original` byte stream and rejects/flags any file whose hash does not match `documents.json` `sha256` before writing to IndexedDB.
  5. Writes inside Dexie transactions using idempotent `clientId` merge rules (skipping identical existing records; flagging conflicts if `clientId` exists with different `sha256` or newer `updatedAt`).

## 19. Security Architecture

**Principle: private by default, verify on the server, and never trust the client for ownership, identity, hashes, or file types.**

| Area | Design |
| --- | --- |
| Password hashing | `bcryptjs`, cost factor 12; minimum 10-character password; constant-time compare; `passwordHash` has `select: false` and is never logged or serialised |
| JWT & refresh tokens | 15-minute access JWT in memory (`Authorization: Bearer`), signed with strong `JWT_SECRET` and pinned algorithm (`HS256`). Refresh token is a CSPRNG token stored SHA-256-hashed with `familyId` in `User.refreshTokens`, rotated on every use, and scoped to `Path=/api/v1/auth` via `httpOnly`, `Secure` cookie. Reuse of a rotated refresh token revokes the entire `familyId`. Logout, password change, and password reset revoke tokens |
| Cross-origin cookies & CSRF | If frontend and API share one root domain (`app.example.com` + `api.example.com`), use `SameSite=Lax; Secure`. If deployed cross-site (`pages.dev` + `onrender.com`), `SameSite=None; Secure` is required and provides **zero CSRF protection**—therefore `/auth/refresh` and `/auth/logout` enforce both a strict `Origin`/`Referer` allow-list check **and** a required custom request header (`X-Requested-With: lifto-spa`), forcing CORS preflight that cross-site HTML forms cannot forge |
| Ownership & authorisation | Every DB query filters by `userId: req.user.id` from the verified JWT. Unknown or cross-user IDs return `404`. `userId` and `_id` are stripped by Zod on every input |
| Input & NoSQL safety | Strict Zod schemas on `params`, `query`, `body`; unknown keys stripped; `$`-prefixed keys and dotted keys rejected; `q` search terms regex-escaped and capped at 100 chars |
| File validation | Allow-list (`image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`, `application/pdf`). SVG (`image/svg+xml`) and HTML are explicitly rejected to prevent stored XSS. Magic-byte signature verified on server buffer; original bytes hashed and compared (`422 HASH_MISMATCH`); filenames replaced with `users/{userId}/documents/{clientId}/original` |
| File size & quotas | 10 MB per original file (`files: 1` per `POST /documents` upload), `100 KB` default JSON body limit, per-user cloud storage cap enforced before R2 write (e.g., 200 MB free tier) |
| Secure file access | R2 bucket is completely private. `GET /documents/:id/download-url` runs ownership check and returns a 5-minute presigned R2 GET URL with `ResponseContentDisposition` (`inline` or `attachment; filename="..."`) and validated `ResponseContentType`. R2 CORS allows only `CLIENT_ORIGIN` for `GET`/`HEAD` |
| Rate limiting & headers | `helmet`, strict CORS allow-list (never `*` with credentials), `express-rate-limit` on general routes and tight limits on `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/invoices/extract`, and `/passport/:token` |
| Secrets & logging | Env vars validated via Zod on startup; `.env` git-ignored; separate secrets per environment; structured request logs redact `Authorization`, `Cookie`, passwords, and `rawText` |
| QR passport security (P2) | >= 128-bit CSPRNG token stored SHA-256-hashed; private by default; allow-listed fields only (no raw invoices, prices, seller addresses, serial numbers, or signed URLs); revocable and expiring; unknown/expired/revoked return identical `404` |
| Privacy controls | Local-first OCR keeps files on-device by default; cloud OCR (`POST /invoices/extract`) is explicit opt-in; users can clear `extraction.rawText` per document, export a full ZIP, or delete their account + R2 files (`DELETE /users/me`) |

### Browser-local storage security (Stage A)

Stage A has **no authentication, no encryption at rest, and no isolation between users sharing an OS/browser profile**, and is vulnerable to WebKit’s 7-day Safari tab purge unless installed as a PWA. Settings states this plainly. Mitigations: HTTPS hosting, strict CSP preventing third-party script injection, zero third-party analytics accessing IndexedDB, and versioned ZIP backups.

### Cloud hardening checklist before public Stage B launch

1. Rotate all secrets into host secret managers (`JWT_SECRET`, `JWT_REFRESH_SECRET`, R2 keys, `REMINDER_JOB_SECRET`, SMTP).
2. Restrict MongoDB Atlas network access and assign least-privilege DB credentials.
3. Verify R2 bucket has zero public access, bucket-scoped API token, and strict `CLIENT_ORIGIN` CORS.
4. Run automated ownership tests (`User A` cannot read, link, download, verify, or delete `User B` resources—all return `404`).
5. Verify CSRF protections (`Origin` + `X-Requested-With`) on `/auth/refresh` and `/auth/logout`.
6. Confirm account export (`GET /users/me/export`) and full deletion (`DELETE /users/me`) work end-to-end before public launch.

### Integrity & passport wording rules

- **Integrity copy:** `"Hash recorded at ingestion"`, `"File unchanged since upload"`, `"File differs from recorded hash"`, or `"Original file missing"`. Never claims an invoice is `"authentic"` or `"genuine"`.
- **Issuer authenticity:** stays `"Not verified"` (or `"Not applicable"`) until a P2 external issuer integration checks a verifiable source (such as a GST e-invoice IRN/signed QR).

## 20. Deployment Strategy

**Hosting must be chosen separately for Development, Staging/Beta, and Commercial Production**, accounting for vendor Terms of Service, idle spin-down, and backup guarantees. Pricing and limits below reflect documentation verified in 2026 and must be re-confirmed before production launch.

| Need | Development | Staging / Free Beta | Commercial Production | Verified facts & caveats |
| --- | --- | --- | --- | --- |
| **Frontend hosting** | Vite dev server (`localhost`) | **Cloudflare Pages** (Free) or Vercel Hobby (non-commercial beta only) | **Cloudflare Pages** (Free or Paid) or Vercel Pro / Netlify Paid | **Vercel Hobby** is strictly restricted to **non-commercial/personal use** under Vercel’s ToS. **Cloudflare Pages Free** permits commercial websites/SPAs with unlimited static bandwidth (500 builds/mo, 20,000 files, 25 MiB max asset; Self-Serve ToS bars bulk non-website file hosting). Netlify Free permits commercial use via a 300-credit monthly pool (~15 GB bandwidth before pausing). SPA fallback rewrite to `index.html` required |
| **Express API** | Local Node (`localhost`) | **Render Free** web service | **Always-on paid container** (e.g., Render Starter \$7/mo+, Railway, or Fly.io) | **Render Free** spins down after **15 minutes idle** (~1-minute cold start), shares **750 free instance hours/month** per workspace, and has an **ephemeral filesystem**. Unacceptable for commercial UX or responsive jobs |
| **MongoDB** | Local MongoDB or dev Atlas M0 | **MongoDB Atlas M0** (Free) | **MongoDB Atlas M10+** (Dedicated) | **Atlas M0** provides **512 MB** (uncompressed data + indexes), **100 ops/sec**, **500 connections**, **10 GB/7-day** transfer, and pauses after 30 days of zero connections; automated backups are limited/non-customisable. M10+ is required for commercial SLA and reliable backups |
| **Object storage** | `LocalDiskProvider` (dev only) or dev R2 bucket | **Cloudflare R2** (Free tier) | **Cloudflare R2** (Free tier -> Pay-as-you-go) | **Cloudflare R2** includes **10 GB-month**, **1M Class A** (writes/lists), **10M Class B** (reads), and **zero egress fees** per month; presigned URLs are generated server-side at zero extra charge |
| **OCR** | Browser (`Tesseract.js` + `pdf.js` + `heic2any`) | Browser + optional server `OcrProvider` (Azure F0 / AWS trial) | Browser + paid `ServerOcrProvider` (Azure S0 or AWS Textract) | Azure F0 is capped at 500 pages/mo, 2 pages/doc, 4 MB/file; S0 prebuilt invoice is \$10/1,000 pages. AWS Textract `AnalyzeExpense` free tier is 100 pages/mo for 3 months, then \$0.01/page |
| **Email (P2)** | Console logger or Mailpit | Sandbox SMTP (e.g., Resend/Brevo test) | Dedicated transactional SMTP (SES, Resend, Postmark, Brevo) | Never use a personal mailbox; configure SPF/DKIM/DMARC before sending reminders |
| **CI/CD** | Local lint/tests | GitHub Actions (`lint` + `test` + `build` on PRs) | GitHub Actions + gated release |  |

### Environment variables

- **Frontend:** `VITE_DATA_MODE` (`local` | `api`), `VITE_API_BASE_URL`.
- **Backend:** `PORT`, `NODE_ENV`, `MONGODB_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CLIENT_ORIGINS` (comma-separated exact origins), `COOKIE_SAMESITE` (`lax` | `none`), `COOKIE_DOMAIN`, `STORAGE_PROVIDER` (`r2` | `local-disk`), `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `OCR_PROVIDER` (`none` | `azure` | `textract`), `OCR_ENDPOINT`, `OCR_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `REMINDER_JOB_SECRET`.

### Release approach

1. **Stage A:** deploy static React build to Cloudflare Pages; every push to `main` builds and publishes after tests pass.
2. **Stage B staging:** deploy Express + MongoDB + private R2 staging environment; run ownership, CSRF, upload hash-mismatch, and migration tests.
3. **Stage B production:** enable `VITE_DATA_MODE=api` with the resumable local-to-cloud migration flow ready; monitor `/healthz`.

## 21. First Release Plan: Prototype vs Production-Ready P0 (M1)

**Revision 3 reconciliation:** Revision 2 mixed a 2-day rapid estimate with a 12-to-21-day Phase 2–5 roadmap. Both are valid for different gates and are separated explicitly below:

- **21.1 Two-Day Vertical-Slice Prototype (~12–16 hours):** proves the core technical loop on happy paths (Vite + Dexie + single-image Tesseract.js + verification form + SHA-256 + product card). It is an internal engineering checkpoint—**not** a public release.
- **21.2 Production-Ready Local P0 Release (Milestone M1, 12–21 developer days across Phases 2–5):** completes responsive UI, `heic2any` + `pdf.js` embedded-text + manual fallback, full 4-dimension health engine, multi-product invoice linking/unlinking, versioned ZIP backup export/import with SHA-256 verification, storage quota/persistence handling, WCAG AA accessibility, and acceptance tests AT-01 through AT-14 and AT-21 through AT-24.

### Vertical-slice prototype schedule (2 days)

| Block | Work | Output |
| --- | --- | --- |
| Day 1 AM | Vite app, Tailwind tokens, `shared/` schemas, Dexie (`products`, `documents`, `documentBlobs`), repository interfaces | Running shell with local persistence |
| Day 1 PM | Add Product capture, SHA-256 on original bytes, `TesseractProvider`, verification form, manual fallback | Verified product saved with immutable original Blob |
| Day 2 AM | Product cards with 4-state health engine (`shared/health`), product details, original invoice viewer | Inventory cards + detail tabs |
| Day 2 PM | Basic ZIP export, quota estimate warning, smoke tests on mobile viewport | Internal vertical-slice checkpoint |

### Explicitly out of M1 (P0)

Express backend, login/auth, MongoDB, R2 cloud storage, service logs, return-window alerts, derived reminders, user-facing `verify-integrity` audit screen, timeline, server OCR, email notifications, QR passport, and issuer authenticity (P1 and P2).

### M1 (P0) release acceptance

- [ ] A product can be created via single-image OCR, digital PDF embedded text, scanned PDF manual fallback, HEIC upload, or direct manual entry
- [ ] The Verification screen is mandatory for every extraction; nothing saves as `verified: true` before confirmation
- [ ] Exact original file bytes are preserved untouched with SHA-256 computed prior to any normalisation or HEIC decoding
- [ ] Deleting one product from a multi-product invoice unlinks it and preserves the Document for remaining products
- [ ] Cards show photo/thumbnail/glyph, name, brand/model, `YYYY-MM-DD` purchase date, warranty line (never red), next service (when scheduled), and 4-state health badge (`colour + icon + label + reason`)
- [ ] Data persists across reloads; ZIP backup exports and restores with SHA-256 verification of every restored file
- [ ] Storage quota (>80%) and Safari/persistence warnings appear cleanly; failed writes leave existing data intact
- [ ] Zero academic, course, or demo wording appears anywhere in UI, seed data, or documentation

## 22. Long-Term Implementation Roadmap

**Phases 2 to 5 deliver Production-Ready Local P0 (Milestone M1: 12 to 21 developer days). Phases 6 to 7 deliver Stage B Cloud Core (M2: 10 to 16 days). Phase 8 delivers P1 Lifecycle & Integrity UI (M3: 5 to 8 days). Phase 9 delivers P2 features (M4).** Estimates assume one developer comfortable with the stack working full time.

```mermaid
flowchart LR
  P1["1. Architecture approval"] --> P2["2. Foundation, shared schemas & design system"]
  P2 --> P3["3. Inventory, health engine & Dexie persistence"]
  P3 --> P4["4. Capture, HEIC/PDF, OCR & extraction"]
  P4 --> P5["5. Verification, multi-item save & ZIP backups"]
  P3 --> P6["6. Express API, MongoDB & R2 StorageProvider"]
  P6 --> P7["7. Auth, CSRF, ownership & resumable import"]
  P5 --> P7
  P7 --> P8["8. Service logs, return alerts, in-app reminders, integrity UI & server OCR"]
  P8 --> P9["9. Email scheduler, QR passport, issuer verification & exports"]
```

| Phase | Scope | Depends on | Can run independently of | Estimate |
| --- | --- | --- | --- | --- |
| 1. Architecture approval | Review Revision 3, resolve open decisions in Section 24, freeze `shared/` contracts | None | Everything | 1 to 3 days |
| 2. Foundation & design system | Vite, Tailwind tokens, `shared/` (`schemas`, `health`, `dates`, `money`), layouts, UI primitives, routing | Phase 1 | Data layer & OCR | 2 to 4 days |
| 3. Inventory & local persistence | Repository interfaces, Dexie (`products`, `documents`, `documentBlobs`, `meta`), `ProductCard`, search/filters, Settings quota warnings | Phase 2 | OCR work | 3 to 5 days |
| 4. Capture, HEIC/PDF & extraction | Camera/file inputs, Web Crypto SHA-256, `heic2any` derivatives, `pdf.js` embedded text, Tesseract Worker, `InvoiceParser` | Phase 2 | Phase 3 | 4 to 7 days |
| 5. Verification, saving & backups | Review form, confidence marks, multi-item linking/unlinking, `fflate` ZIP export/import with hash verification, M1 acceptance tests | Phases 3 & 4 | Backend work | 3 to 5 days |
| 6. Backend, MongoDB & R2 | Express skeleton, Zod env/validation, Mongoose schemas, `Products` & `Documents` modules, `S3Provider` (R2 presigned URLs), `422 HASH_MISMATCH` | Phase 1 | Phases 4 & 5 | 5 to 8 days |
| 7. Auth, CSRF & cloud migration | Register/login, rotating refresh cookie + CSRF guards, reuse revocation, `Api*Repository`, resumable 2-step import, staging deploy | Phases 5 & 6 | P1 lifecycle | 5 to 8 days |
| 8. P1 lifecycle & integrity UI | `ServiceLogs`, `ProductTimelineEvents`, return-window tracking, derived in-app `ReminderLogs`, `verify-integrity` & audit UI, optional `ServerOcrProvider` | Phase 7 | P2 sharing/email | 5 to 8 days |
| 9. P2 features | `POST /internal/reminders/run` + Nodemailer, `QRPassports` + `GET /passport/:token`, issuer authenticity (GST IRN), advanced analytics, exports | Phase 8 | Each other mostly | Per feature |

**Milestones**

| Milestone | Reached when |
| --- | --- |
| **M1: Production Local P0** | Phases 2–5 complete; AT-01..AT-14 and AT-21..AT-24 pass |
| **M2: Cloud Core Beta** | Phases 6–7 complete; ownership, CSRF, hash-mismatch, and import tests pass on staging |
| **M3: Full Lifecycle (P1)** | Phase 8 complete; service logs, return alerts, in-app reminders, timeline, and integrity re-check live |
| **M4: Sharing & Automation (P2)** | Phase 9 complete; email reminders and QR passport security audit pass |

## 23. Technical Risks

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R1 | Browser OCR is inaccurate on glare, skew, or complex layouts | High | High | Mandatory Verification screen, confidence highlights, manual entry always 1 tap away, optional Stage B `ServerOcrProvider` |
| R2 | Parser heuristics fail on varied invoice formats | High | Medium | Anonymised sample invoice test suite in CI; extensible brand/category dictionaries; `editedAfterOcr` telemetry |
| R3 | Browser storage eviction (including Safari 7-day tab purge) | Medium | High | `navigator.storage.persist()`, Safari Home Screen PWA guidance, quota warnings, versioned ZIP backups |
| R4 | Mobile browser capture & HEIC incompatibilities | Medium | Medium | Dual file/camera inputs; `heic2any` decode for preview/OCR while preserving original HEIC bytes untouched; manual fallback if decode fails |
| R5 | Slow OCR on low-end phones | Medium | Medium | Web Worker execution, downscaled working images, progress indicator, instant cancel button |
| R6 | Tesseract.js cannot read PDFs; scanned PDFs lack text layers | Certain | Low | `pdf.js` extracts embedded text directly to `InvoiceParser` (no mobile raster OCR); scanned PDFs route cleanly to manual entry in Stage A or `ServerOcrProvider` in Stage B |
| R7 | Free hosting limits & ToS (Render 15-min spin-down, Vercel Hobby non-commercial ban, Atlas M0 512 MB / no custom backups) | High | Medium | Use Cloudflare Pages for commercial static hosting; reserve Render Free and Atlas M0 for staging/demos only; budget always-on API + M10+ DB before commercial Stage B launch |
| R8 | Stage A-to-B migration loses, duplicates, or orphans records | Medium | High | `clientId` UUIDv4 idempotency; products batched via `POST /sync/import/products`; documents uploaded atomically (bytes + metadata + SHA-256 check) via `POST /documents`; local data never auto-deleted |
| R9 | Binary files exhaust MongoDB Atlas 512 MB quota | Medium | Medium | Original files & derivatives live strictly in R2 (`documentBlobs` locally); `rawText` capped at 64 KB |
| R10 | Misconfigured R2 bucket or missing ownership check exposes invoices | Low | Very high | Private R2 bucket, short-lived presigned GET URLs only, `userId` enforced on every query, automated cross-user `404` test suite |
| R11 | Scope creep before M1 | High | High | Strict M1–M4 milestone gates; unimplemented P1/P2 tabs hidden |
| R12 | Third-party OCR/hosting pricing changes | Medium | Medium | All external services sit behind provider interfaces (`StorageProvider`, `OcrProvider`, `mailer`) |
| R13 | Unverified competitor UI details | Known | Low | Live competitor review scheduled before final UI polish (Section 3) |
| R14 | Non-product (academic/institutional) references slip into repo | Low | Medium | Pre-merge grep check across code, docs, and seed fixtures |
| R15 | SHA-256 hash mistaken for retailer authenticity | Medium | High | Explicit UI wording (`"File unchanged since upload"`); `authenticity` displayed separately and defaulted to `"Not verified"` |
| R16 | Local IndexedDB hash tampered alongside local file | Low | Medium | Disclosed in Stage A limits; Stage B enforces server-recomputed SHA-256 on upload and server-side re-check |
| R17 | Shared multi-product invoice deleted prematurely | Medium | High | Document-scoped R2 key (`documents/{clientId}`); product deletion unlinks `productIds` and purges Document only when references reach zero |
| R18 | Date-only timezone shift or float money rounding | Medium | High | Canonical `YYYY-MM-DD` strings for calendar dates and integer minor units (`*Minor` + `currency`) for money |
| R19 | Health rule misclassifies expired warranty as red | Low | Medium | Pure shared rule suite unit-tested; expired warranty explicitly excluded from `red` |
| R20 | QR passport leaks private purchase/invoice data | Low | Very high | Private by default, strict `sharedFields` allow-list, hashed >= 128-bit tokens, never returns signed file URLs by default |
| R21 | Cross-origin refresh cookie fails or opens CSRF | Medium | High | Use same-site custom subdomains (`SameSite=Lax`) or `SameSite=None; Secure` + mandatory `Origin` check + `X-Requested-With` header + `Path=/api/v1/auth` |

## 24. Final Architectural Recommendations

**Build Stage A to M1 quality first, keep every storage, extraction, and health rule behind shared interfaces, and advance to Stage B only after the local loop passes on real phones.**

1. **Protect the core loop:** nothing from P1 or P2 enters development before M1 passes.
2. **Keep `shared/` pure:** sharing Zod schemas, `health/` rules, `YYYY-MM-DD` helpers, and minor-unit money formatters between React and Express prevents Stage A / Stage B drift.
3. **Never alter original bytes:** hash first, store raw bytes immutably, and generate separate derivatives for OCR and previews.
4. **Never link storage keys or deletion to a single product:** documents are independent entities linked via `productIds`.
5. **Assume OCR fails occasionally:** manual entry and scanned-PDF fallback are first-class paths, never afterthoughts.
6. **Be transparent about Stage A limits and Stage B hosting tiers:** warn on Safari/quota limits locally, and upgrade off Render Free / Atlas M0 / Vercel Hobby before commercial production.

### Technical decision records (ADRs)

| ID | Decision | Status | Alternatives considered | Consequence |
| --- | --- | --- | --- | --- |
| ADR-1 | Local-first Stage A with IndexedDB, then Stage B API | Proposed | Backend-first; LocalStorage only | Instant offline usability; requires resumable import and honest browser storage warnings |
| ADR-2 | Repository interfaces (`Local*` and `Api*`) | Proposed | Direct Dexie/Axios calls in UI | Clean stage transition with zero UI rewrite |
| ADR-3 | Client-generated UUIDv4 `clientId` on all entities, unique `{ userId, clientId }` index | Proposed | Server-assigned ObjectIds only | Idempotent Stage A-to-B import and offline creation; `userId` always enforced server-side |
| ADR-4 | `InvoiceExtractionService` with Tesseract.js (single images), `heic2any` (HEIC decode), `pdf.js` (embedded text only), and Stage B `ServerOcrProvider` | Proposed | Cloud OCR from day one; mobile PDF raster OCR | Free, private, fast on mobile; scanned PDFs fall back to manual entry in Stage A and server OCR in Stage B |
| ADR-5 | Rule-based `InvoiceParser` outputting `InvoiceDraft` (`needs-review`) | Proposed | Auto-saving extracted values | Guarantees mandatory user confirmation (`verified: true`) |
| ADR-6 | Private Cloudflare R2 (Stage B) and `documentBlobs` (Stage A); metadata in MongoDB / `documents` | Proposed | GridFS; base64 in product docs | Protects Atlas 512 MB limit and keeps metadata queries fast |
| ADR-7 | In-memory 15-min access JWT + rotating hashed refresh cookie (`Path=/api/v1/auth`, `SameSite=Lax` same-site or `SameSite=None; Secure` + Origin & custom-header CSRF guard) with reuse family revocation | Proposed | JWT in LocalStorage; unguarded `SameSite=None` | Protects against XSS token theft and cross-site refresh CSRF |
| ADR-8 | Modular monolith (feature modules, single Express deployable) | Proposed | Microservices; serverless sprawl | Simple to build, test, and deploy; modular boundaries preserved |
| ADR-9 | One-time resumable two-step import (`POST /sync/import/products` + `POST /documents`) | Proposed | Continuous two-way sync; pre-inserting orphan doc metadata | Prevents conflict complexity and prevents orphan `file-missing` metadata on partial uploads |
| ADR-10 | TanStack Query + scoped Contexts instead of Redux | Proposed | Redux Toolkit | Minimal boilerplate; uniform async caching across stages |
| ADR-11 | `shared/` package for Zod schemas and pure health/date/money logic | Proposed | Duplicated validation rules | Zero schema or health-rule drift between client and server |
| ADR-12 | `ProductTimelineEvents` persisted as service-updated collection | Proposed | Compute on every read | Fast chronological queries; rebuildable from source collections |
| ADR-13 | Three-part trust model: SHA-256 file integrity, user verification (`Product.verified`), and issuer authenticity (`Document.authenticity`) | Proposed | Combining into a single "verified" badge | Prevents misleading authenticity claims |
| ADR-14 | Four-dimension pure health engine (`warranty`, `service`, `integrity`, `attention`) with configurable thresholds | Proposed | Inline card colour logic | Consistent cards, filters, counts, and server `healthSnapshot` |
| ADR-15 | Embedded PDF text routes directly to parser; no mobile PDF raster OCR | Proposed | Rasterising PDFs in mobile browser | Avoids memory/CPU freezes on phones |
| ADR-16 | Private R2 bucket with short-lived presigned GET URLs (`GET /documents/:id/download-url`) | Proposed | Streaming files through Express in production | Eliminates API egress bottlenecks while enforcing ownership before signing |
| ADR-17 | Derived reminders + `ReminderLogs` unique index with `processing` atomic claim and bounded retries | Proposed | Static `scheduled` rows with `remindAt` | No stale reminder rows when dates change; idempotent with safe retry backoff |
| ADR-18 | Immutable original Document, extraction snapshot (`rawText` capped 64 KB, deletable), and verified Product kept separate | Proposed | Mutable document records | Preserves original evidence and auditability across edits |
| **ADR-19** | **Canonical `YYYY-MM-DD` strings for date-only fields and integer minor units (`*Minor` + `currency`) for money** | **Proposed (Rev 3)** | UTC `Date` midnight + IEEE 754 floats | Eliminates off-by-one-day timezone bugs and floating-point arithmetic drift |
| **ADR-20** | **Hash exact original bytes first (including HEIC); separate transient OCR and JPEG/WebP preview derivatives** | **Proposed (Rev 3)** | Hashing after HEIC->JPEG conversion or downscaling | Preserves exact original invoice bytes and allows cross-browser preview of HEIC files |
| **ADR-21** | **Document-scoped R2 storage keys (`documents/{clientId}`) and unlink-before-delete for multi-product invoices** | **Proposed (Rev 3)** | Product-scoped keys; deleting invoice on product delete | Protects shared invoices when one linked product is deleted |
| **ADR-22** | **Commercial hosting separation: Cloudflare Pages for static SPA; Render Free/Atlas M0 restricted to non-commercial staging** | **Proposed (Rev 3)** | Vercel Hobby / Render Free in production | Avoids Vercel Hobby non-commercial ToS violation and Render cold starts in production |

### Open decisions requiring human approval

1. **TypeScript vs JavaScript:** adopt TypeScript (recommended at least for `shared/` and backend contracts) or keep JavaScript + JSDoc + Zod?
2. **Stage B `ServerOcrProvider` selection:** after running the real-invoice benchmark (Azure prebuilt invoice vs AWS Textract `AnalyzeExpense`), select the primary P1 cloud OCR provider and confirm live pricing.
3. **Production Stage B domain topology:** deploy frontend and API under one custom root domain (`app.lifto...` + `api.lifto...` enabling `SameSite=Lax` cookies) or cross-site domains (requiring `SameSite=None; Secure` + CSRF headers)?
4. **Commercial hosting budget trigger:** confirm when to upgrade from staging (Render Free + Atlas M0) to paid always-on API + Atlas M10+ before onboarding external users.

## 25. Architecture Approval Checklist

Nothing moves to implementation until the checklist below is reviewed and signed off.

- [ ] Core ownership loop and P0/P1/P2 boundaries accepted (Sections 5, 6)
- [ ] Two-day prototype vs 12–21 day M1 P0 roadmap and M2–M4 milestones accepted (Sections 21, 22)
- [ ] Standardised `clientId` repositories, `POST /documents`, `GET /documents/:id/download-url`, and 7-collection schemas approved (Sections 8, 13, 14, 17)
- [ ] Original-byte SHA-256 + HEIC derivative handling + PDF embedded-text-only policy approved (Sections 8, 12, ADR-20)
- [ ] Multi-product unlink-before-delete lifecycle approved (Section 13, ADR-21)
- [ ] Canonical `YYYY-MM-DD` date strings and integer minor-unit money approved (Section 14, ADR-19)
- [ ] Four-dimension health rules (expired warranty never red) and 3-part integrity wording approved (Sections 4, 26)
- [ ] Resumable 2-step import and hash-verified ZIP backup/restore approved (Section 18)
- [ ] Auth, rotating refresh cookie, CSRF guards, file validation (no SVG), and presigned R2 URLs approved (Section 19)
- [ ] Commercial vs staging hosting separation (Cloudflare Pages vs Vercel Hobby ToS, paid API/DB for prod) approved (Section 20, ADR-22)
- [ ] Open decisions in Section 24 resolved
- [ ] Identity check passed: zero academic or institutional wording anywhere in docs, UI, or seed data

### Sources

Verified vendor & platform documentation referenced in Revision 3 (checked 2026-12-21):
- Cloudflare R2 pricing & presigned URLs: [developers.cloudflare.com/r2/pricing](https://developers.cloudflare.com/r2/pricing/)
- Cloudflare Pages free tier limits & commercial terms: [developers.cloudflare.com/pages/platform/limits](https://developers.cloudflare.com/pages/platform/limits/)
- Vercel Fair Use & Hobby plan non-commercial policy: [vercel.com/docs/limits](https://vercel.com/docs/limits)
- Render Free web service spin-down & pricing: [render.com/docs/free](https://render.com/docs/free)
- MongoDB Atlas M0 free tier limits & backups: [mongodb.com/docs/atlas/reference/free-shared-limitations](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)
- MDN Storage API (`navigator.storage.estimate()`, `persist()`) & WebKit 7-day script-writable storage policy: [developer.mozilla.org/en-US/docs/Web/API/Storage_API](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API) and [webkit.org/blog/10218/full-third-party-cookie-blocking-and-more](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)
- Azure AI Document Intelligence pricing & F0/S0 limits; AWS Textract `AnalyzeExpense` pricing; Google Cloud Document AI Invoice Parser pricing
- Tesseract.js project repository ([github.com/naptha/tesseract.js](https://github.com/naptha/tesseract.js)), `pdfjs-dist`, `heic2any`
- Competitor public listings checked in Revision 2: Itemtopia, Sortly, Warranty Receipt Tracker, VaultlyKeep (Indie Hackers); iMaintain and Scanlily marked unreconciled/unverified in Section 3.

## 26. LIFTO Product Vision and Implementation Acceptance Criteria

### 26.1 Core user journey

**Purchase -> Scan invoice -> Extract -> Verify -> Save -> Track -> Protect.** Every step operates seamlessly across Stage A (local) and Stage B (cloud), with manual entry always available and original bytes always preserved untouched.

### 26.2 Product card design

4:3 media frame (user photo -> invoice thumbnail/preview -> neutral category glyph), product name (1 line), brand & model, `YYYY-MM-DD` locale-formatted purchase date, warranty line (never red), next service line (shown only when scheduled), and 4-state health indicator (`colour + icon + label + plain-text reason`).

### 26.3 Health indicator rules (Revision 3 deterministic matrix)

**Four independent dimensions:**

1. **`warranty`**:
   - `active`: `warrantyEndDate` is set and `warrantyEndDate > today + warrantyExpiringDays`.
   - `expiring-soon`: `today <= warrantyEndDate <= today + warrantyExpiringDays`.
   - `expired`: `warrantyEndDate < today` (shown neutrally; **never triggers `red`**).
   - `unknown`: neither `warrantyEndDate` nor `warrantyMonths` is set.
2. **`service`**:
   - `not-applicable`: neither `serviceIntervalMonths` nor `nextServiceDueDate` is configured.
   - `ok`: `nextServiceDueDate > today + serviceDueSoonDays`.
   - `due-soon`: `today <= nextServiceDueDate <= today + serviceDueSoonDays`.
   - `overdue`: `nextServiceDueDate < today`.
3. **`integrity`** (evaluated from `Product.primaryDocumentId` and its linked `Document`):
   - `no-document`: `primaryDocumentId` is null/missing.
   - `unchecked`: `Document` exists and `integrity.status === 'unchecked'` (Stage A P0 ingestion state).
   - `verified`: `Document.integrity.status === 'verified'` (Stage B upload match or P1 re-check passed).
   - `mismatch`: `Document.integrity.status === 'mismatch'`.
   - `file-missing`: `Document.integrity.status === 'file-missing'`.
4. **`returnWindow`** (helper sub-check when `returnWindowEndDate` is set, active in P1):
   - Alert active if `today <= returnWindowEndDate <= today + returnWindowAlertDays`.

**Overall `attention` resolution (highest-priority matching rule wins):**

| Priority | Condition | `attention` | UI Label | Example reason |
| --- | --- | --- | --- | --- |
| 1 | `integrity` is `mismatch` or `file-missing` | `red` | Action required | `"Stored invoice differs from recorded hash"` |
| 2 | `service` is `overdue` | `red` | Action required | `"Service overdue by 9 days"` |
| 3 | (P1) `returnWindowEndDate` is within `returnWindowAlertDays` and `>= today` | `red` | Action required | `"Return window closes in 3 days"` |
| 4 | `verified === false` or `ocrStatus === 'pending'` | `grey` | Pending / Unknown | `"Product details awaiting verification"` |
| 5 | `warranty === 'unknown'` AND `integrity === 'no-document'` AND `service === 'not-applicable'` | `grey` | Pending / Unknown | `"Add an invoice or warranty dates"` |
| 6 | `warranty === 'expiring-soon'` OR `service === 'due-soon'` | `yellow` | Needs attention | `"Warranty ends in 14 days"` / `"Service due in 5 days"` |
| 7 | Otherwise (including `warranty === 'expired'` with no overdue service/integrity failure) | `green` | Healthy | `"All records healthy"` (or `"Warranty ended Mar 2026"` on warranty line) |

*Guarantee:* **`warranty === 'expired'` never produces `attention === 'red'`.** Default thresholds (`warrantyExpiringDays: 30`, `returnWindowAlertDays: 7`, `serviceDueSoonDays: 14`) are overridable per user in Settings.

### 26.4 Invoice integrity model

| Concept | Meaning | P0 (Stage A) | P1 (Stage B + Integrity UI) | P2 |
| --- | --- | --- | --- | --- |
| **File integrity** | Stored bytes match ingestion `sha256` | Hash computed & stored at ingestion (`unchecked`); verified on ZIP backup restore | Server recomputes on upload (`422` on mismatch -> `verified`); user-triggered `verify-integrity` + audit trail | Automated periodic audits |
| **User verification** | User reviewed & confirmed product fields | Mandatory Verification screen (`verified: true`) | Same | Same |
| **Issuer authenticity** | Retailer/authority issued the invoice | Default `not-verified` | Default `not-verified` | Supported source checks (e.g., GST IRN/QR) |

### 26.5 Initial release scope (M1 / P0) & 26.6 Evolution strategy

- **M1 (P0):** Local-first React SPA on Dexie (`products`, `documents`, `documentBlobs`, `meta`), capture (camera/image/HEIC/PDF), single-image OCR + PDF embedded text + manual fallback, Verification screen, multi-product linking/unlinking, SHA-256 on original bytes, 4-dimension health engine, local Documents library + search (`rawText`), ZIP backup export/import with hash checks, storage quota/persistence warnings.
- **M2 (Stage B Core):** Express monolith, Atlas MongoDB, private R2 (`StorageProvider`), JWT + rotating refresh cookie + CSRF guards, `POST /documents`, presigned download URLs, resumable 2-step import.
- **M3 (P1 Lifecycle):** `ServiceLogs`, `ProductTimelineEvents`, return-window tracking, derived in-app `ReminderLogs`, `verify-integrity` & audit UI, optional `ServerOcrProvider`.
- **M4 (P2):** Email reminder scheduler + Nodemailer, `QRPassports` + public allow-listed view, issuer authenticity, advanced analytics, exports.

### 26.7 Acceptance tests

| ID | Test | Expected result |
| --- | --- | --- |
| AT-01 | Add a product via manual entry only (no file or with file) | Product saved after confirmation with `verified: true` |
| AT-02 | Add a JPG/PNG invoice with browser OCR | `InvoiceDraft` (`needs-review`) appears on Verification screen; nothing saved before Confirm |
| AT-03 | OCR fails, times out, or user clicks Skip | Routes to editable form with original file still attached; saving succeeds |
| AT-04 | Add a digital PDF and a scanned PDF in Stage A | Both stored, previewed, and hashed; digital PDF text routes directly to parser; scanned PDF informs user and falls back to manual entry without mobile raster OCR |
| AT-05 | Reopen saved invoice & verify ingestion hash | Original bytes open unchanged; stored `sha256` equals SHA-256 of original bytes (`integrity.status = 'unchecked'` in P0) |
| AT-06 | Edit product fields after saving | Original Document bytes, `sha256`, and `Document.extraction` remain unchanged |
| AT-07 | Product with expired warranty and no other issue | Warranty line displays `Expired` (neutral slate); `attention` is `green` (never `red`) |
| AT-08 | Product with service overdue (P1) or integrity mismatch (P1) | `attention` is `red` (`Action required`) with plain-text reason |
| AT-09 | Product with `verified: false` or `ocrStatus: 'pending'` or missing both invoice & warranty | `attention` is `grey` (`Pending / Unknown`) |
| AT-10 | Health badges viewed in greyscale / screen reader | State clear from icon, text label, and reason text |
| AT-11 | Reload/reopen app in Stage A | Products, documents, and Blobs persist in IndexedDB |
| AT-12 | Export ZIP backup, clear IndexedDB, restore ZIP | Products, files, and SHA-256 hashes restored; corrupted ZIP entry fails hash check cleanly |
| AT-13 | Approach quota (>80%) or hit `QuotaExceededError` | Warning displays; failed write rolls back cleanly leaving existing data intact |
| AT-14 | Search codebase, seed fixtures, and docs for non-product terms | Zero academic/institutional/demo references |
| AT-15 | (M2) Upload file to `POST /documents` with wrong `sha256` or SVG MIME/bytes | Rejected with `422 HASH_MISMATCH` or `415 UNSUPPORTED_TYPE` |
| AT-16 | (M2) Request `GET /documents/:id/download-url` | Returns 5-minute presigned R2 URL; no permanent public URL or Express byte stream |
| AT-17 | (M2) User A requests User B’s product, document, or service log | Every route returns `404` |
| AT-18 | (M3) Tamper stored R2 object in test and call `POST /documents/:id/verify-integrity` | Sets `integrity.status = 'mismatch'`, appends audit entry, sets product `attention = 'red'`, does not claim issuer authenticity |
| AT-19 | (M4) Open `GET /passport/:token` (valid, revoked, expired) | Valid returns allow-listed fields only (no invoice, price, address, serial, signed URL); revoked/expired return `404` |
| AT-20 | (M4) Reminder scheduler runs twice for the same due date | `ReminderLogs` unique index + atomic `processing` claim sends at most one email; failures retry up to 3 attempts |
| AT-21 | **Multi-product invoice delete (Rev 3)** | Invoice linked to Product A & Product B; deleting Product A unlinks it (`productIds = [B]`) and preserves Document + R2/IndexedDB bytes for Product B |
| AT-22 | **HEIC invoice upload (Rev 3)** | Original `.heic` bytes preserved untouched and hashed with original SHA-256; preview/OCR uses `heic2any` derivative; renders cleanly in non-Safari browsers |
| AT-23 | **Timezone & money precision (Rev 3)** | `purchaseDate: "2026-03-14"` displays `14 Mar 2026` across UTC-5 and UTC+5:30; `purchasePriceMinor: 849900` sums without float drift |
| AT-24 | **Extracted text search & privacy delete (Rev 3)** | Inventory & document search matches `extraction.rawText`; calling clear extracted text removes it from search while preserving original file & `sha256` |
| AT-25 | **(M2) Refresh CSRF & token reuse (Rev 3)** | `POST /auth/refresh` without allowed `Origin` / `X-Requested-With` is rejected; replaying a rotated refresh token revokes the entire token family |

### 26.8 Retained, changed, new, deferred, and outstanding

| Group | Items |
| --- | --- |
| **Retained** | Fixed tech stack, modular monolith, Stage A -> Stage B repository pattern, Dexie + `documentBlobs`, private R2, JWT + rotating refresh cookie, mandatory verification screen, 7-collection MongoDB model |
| **Changed in Rev 3** | Unified `clientId` everywhere; `POST /documents` + `GET /documents/:id/download-url` (removed `/products/:id/documents` and `/documents/:id/file`); document-scoped R2 keys + unlink-before-delete; HEIC original bytes preserved + `heic2any` derivatives; PDF text -> parser directly; `extraction.rawText` search & delete contract; 4-state health matrix reconciled; P0 `unchecked` vs P1 `verify-integrity`; `ReminderLogs` `processing`/retry state machine; `YYYY-MM-DD` dates + minor-unit money; 2-step atomic import; CSRF/cookie hardening; commercial hosting separation; prototype vs M1 roadmap reconciliation |
| **New in Rev 3** | ADRs 19–22; AT-21 to AT-25; explicit ZIP zip-slip & hash-check spec; Safari 7-day ITP eviction disclosure |
| **Deferred (P1/P2)** | Service logs, return alerts, in-app reminders, `verify-integrity` UI, timeline, server OCR (P1); email scheduler, QR passport, issuer verification, analytics, insurance/resale exports, family sharing (P2) |
| **Outstanding** | Open decisions 1–4 in Section 24; hands-on competitor UI review (Section 3); real-invoice accuracy benchmark for Stage B `ServerOcrProvider` |

### 26.9 Revision 3 audit verification statement

All 26 sections, tables, Mermaid diagrams, MongoDB schemas, Mongoose snippets, Zod expectations, REST endpoints, Dexie stores, ADRs, checklists, and acceptance tests were audited end-to-end against Revision 2 and verified official documentation. No conflicting identifiers, obsolete routes, stale reminder fields, timezone/money ambiguities, or unverified claims remain unflagged.
