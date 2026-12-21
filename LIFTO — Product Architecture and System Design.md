# LIFTO — Product Architecture and System Design

Dec 20, 2026 · @jai

## 1. Executive Summary

LIFTO ships in two connected stages on one codebase: a frontend-only release that works offline in the browser (Stage A), then the same React app pointed at an Express + MongoDB API (Stage B). Nothing built in Stage A is thrown away, because the UI talks only to repository interfaces, and Stage B swaps the implementation behind them.

**The product’s core is one loop:** capture or upload an invoice, run OCR, review and correct the extracted fields, save the product, reopen it later with the original invoice attached. Every architectural choice below protects that loop first.

**Decisions that shape everything else**

| # | Decision | Why it matters |
| --- | --- | --- |
| 1 | Modular monolith: one React SPA, one Express API, one MongoDB database | Fits a small team; no microservices to operate |
| 2 | Repository interfaces (`ProductRepository`, `DocumentRepository`, ...) with `LocalRepository` (IndexedDB) and `ApiRepository` (Axios) implementations | Stage A to Stage B is a configuration switch plus a one-time upload, not a rewrite |
| 3 | Records get a client-generated UUID from day one | Local records can later be pushed to MongoDB without ID remapping |
| 4 | OCR sits behind an `OcrProvider` interface. Stage A: Tesseract.js in the browser plus a rule-based field parser. Stage B: same, with an optional server-side provider | Free, private, no paid dependency at launch; upgradeable when accuracy demands it |
| 5 | OCR output is a draft. Nothing is saved until the user confirms the form | Meets the “not automatically verified” rule; each field carries a confidence and a source |
| 6 | Invoice files never go in LocalStorage (Stage A: IndexedDB Blobs; Stage B: object storage, not MongoDB) | Binary files stay out of the 512 MB free database |
| 7 | Feature order is P0 (inventory, capture, OCR, verify, detail, invoice retrieval) then P1 then P2 | The invoice-to-product loop is never delayed by secondary features |

**Stack is the established one**, with only small supporting libraries: React, Tailwind CSS, React Router, Axios, Lucide React on the frontend; Node.js, Express.js, MongoDB, Mongoose, JWT, bcryptjs, Multer, Nodemailer on the backend. Supporting additions are Vite (build), Dexie (IndexedDB), Tesseract.js and pdf.js (OCR), Zod (shared validation), React Hook Form, and TanStack Query. Each is justified in section 7.

**What a first release can honestly be:** a one-day MVP (section 21) delivers invoice upload or camera capture, in-browser OCR, an editable review form, a saved inventory, and a detail page that shows the original invoice, all stored on the user’s own device with the limits of browser storage stated in the UI.

### Revision 2: what changed after the independent research and the final product vision

The 25-section structure is kept and a 26th section (vision and acceptance criteria) is added. Every earlier decision is listed below as retained or changed.

| Category | Items |
| --- | --- |
| **Retained** | Modular monolith; two connected stages; repository interfaces; client-generated UUIDs; review-before-save; Dexie as the IndexedDB wrapper (`idb` is an interchangeable option); one-time import instead of continuous sync; files kept out of MongoDB; TanStack Query plus Context; the full established stack; the roadmap phase structure |
| **Changed** | Stage A OCR is now optional assistance on a single image, with manual entry always available, and PDFs are read for embedded text only (no raster OCR in the browser). Stage B extraction moves to the Express backend using an invoice-specific provider behind an adapter. Object storage is Cloudflare R2 with private buckets and short-lived signed URLs. Collections and fields renamed (`ownerId` to `userId`, `id` to `clientId`, ServiceRecords to ServiceLogs, Reminders to ReminderLogs) and QRPassports added. Reminders are derived from product dates. Warranty information, the health indicator and the integrity hash move into P0. The one-day MVP now covers the core loop only; full P0 is about two days |
| **New requirements** | Product Health Indicator with four separate status dimensions and configurable rules; SHA-256 document integrity with audit history; return-window deadline; serial number and tax fields; storage quota and persistence warnings; product card specification; passport privacy defaults; acceptance criteria |
| **Deferred** | QR passport generation, public sharing, issuer verification, email notifications, advanced analytics, insurance exports, resale readiness, family sharing, multi-page PDF raster OCR in the browser |
| **Outstanding risks** | See section 23, risks R15 to R21 |

Section 26 holds the product vision, card design, health rules, integrity model, release scope and acceptance tests.

## 2. Product Positioning

**LIFTO is the lifecycle record for things you own: the invoice becomes the product, and the product keeps its own history.** Tagline: *Every Product Has a Story.*

**Who it is for (initial):** individuals and households who buy electronics, appliances and other durable goods and want one place for the invoice, warranty dates and service history. Later segments: families sharing products, and sellers who want to hand a buyer a verified product history.

**Where it sits among existing tools**

| Approach | What it does well | Gap LIFTO targets |
| --- | --- | --- |
| Generic home inventory apps | Flexible item lists, photos, custom fields | Entry is manual; the invoice is an attachment, not the source of the record |
| Maintenance/CMMS tools | Schedules, work orders, asset hubs | Built for facilities and plants, not a consumer’s purchase history |
| Warranty-tracker apps | Expiry reminders | Narrow: no repair history, no resale story |
| Folders, email, WhatsApp | Free, already there | Nothing connects purchase, warranty, repair and resale |

**Differentiators, in priority order**

1. Invoice-first entry: the product record is created from the invoice, with the original file always one tap away.
2. A single lifecycle per product: purchase, warranty, service, repair and resale as one timeline.
3. Trust by design: extracted data is always reviewed by the user; private documents are never public by default.
4. Works before sign-up: Stage A runs on the device with no account.

**Naming and identity rule:** LIFTO’s UI, code, README, metadata and seed data carry only product identity. No institutional, course or evaluation references appear anywhere. Seed data uses generic, clearly fictional products.

## 3. Competitor Research

**Method and limits.** Research used search results and public store listings. The direct pages for Itemtopia, iMaintain and Sortly could not be opened in this session, and the Itemtopia web app (app.itemtopia.com) could not be inspected at all, so nothing below describes its interface. Statements are limited to what listings and third-party pages say; no screenshots or UI details are invented. Findings should be re-checked by opening the live products before design sign-off.

| Product | What it is (verified from listings) | Patterns worth learning | Where LIFTO differs |
| --- | --- | --- | --- |
| [Itemtopia](https://apps.apple.com/app/id952405279) | Visual home and work inventory app. Items carry notes, reminders, documents, warranties, receipts and linked services, with a QR code on the item ([media assets page](https://www.itemtopia.com/media-assets)). Warranty reminders go out 30 days before expiry ([store listing](https://apps.apple.com/us/app/itemtopia-%EC%95%84%EC%9D%B4%ED%85%9C%ED%86%A0%ED%94%BC%EC%95%84-%EA%B0%84%EB%8B%A8%ED%95%9C-%EC%9E%AC%EA%B3%A0-%EA%B4%80%EB%A6%AC/id952405279?l=vi)). Free with in-app purchases; Premium listed at $7.99 monthly and $79.99 yearly. A separate [Lite version](https://mwm.ai/apps/itemtopia-lite/6756947664) is described as local-only with no account | Item page as a hub with tabs for receipts, warranties and reminders; custom fields; a no-account local tier that mirrors LIFTO’s Stage A idea; search across receipts, notes and photos ([site](https://www.itemtopia.com/home-3)) | LIFTO starts from invoice capture and OCR rather than manual item entry, and treats the lifecycle timeline as the central view |
| iMaintain | The listing found under this name is an AI maintenance and CMMS app for technicians and managers: work orders, an asset hub, manuals and SOPs, and downtime insights ([App Store listing](https://apps.apple.com/app/6748581405)). It could not be confirmed that this is the same product as imaintain.ai | Asset hub as a single place per asset; manuals and documents attached to the asset; scheduled tasks | Industrial focus. LIFTO borrows the asset-centred structure but not work-order complexity |
| [Sortly](https://www.sortly.com/) | Mobile-first inventory app with folders, custom fields and tags, item photos, barcode and QR scanning and label generation, and date-based alerts ([App Store listing](https://apps.apple.com/app/id529353551)). Free plan: 1 user, 100 unique items; paid plans from $49 per month ([Capterra](https://www.capterra.com/p/169199/Sortly-Pro/pricing/)) | Folder hierarchy, strong photo-first item cards, QR labels, tiered limits that are easy to understand | Business stock tracking, not a consumer purchase and warranty record |
| Small warranty trackers (e.g. [Warranty Receipt Tracker](https://apps.apple.com/app/id6739620977)) | Scan receipts, store records on the device, expiry alerts | Single-purpose clarity; on-device privacy as a selling point | Narrow scope: no repair history, no lifecycle view |

**Patterns adopted for LIFTO’s original design**

- A product page that works as a hub (documents, warranty, service, timeline) rather than a flat record.
- Photo-forward cards with the key fact (warranty status) visible without opening the product.
- Local-first start with an honest upgrade path to cloud.
- Search that reaches across product fields and extracted invoice text.
- Simple, visible limits and states instead of hidden behaviour.

**What LIFTO will not copy:** layouts, iconography, copy or screenshots from any of these products. The visual system in section 4 is designed independently.

**Coverage of the requested research areas.** Dashboard, navigation, empty states and onboarding could not be verified from the inaccessible live apps, so those areas are designed from first principles in section 4 and flagged for a hands-on review of the real products before final approval.

### Independent research integration (revision 2)

An independent browser-based research report was supplied. Its findings are listed as reported; the third column states what could be confirmed from public pages in this session.

| Product | Reported finding | Independently checked here | Use in LIFTO |
| --- | --- | --- | --- |
| Itemtopia | Quick-action tiles, product-centric navigation, receipt feed, product QR and sharing | Item pages with receipts, warranties and a QR code are shown on the [media assets page](https://www.itemtopia.com/media-assets). Tiles and the receipt feed could not be confirmed | Dashboard quick actions; the product page as a hub; receipts shown under Documents; QR deferred to P2 with stricter privacy |
| Sortly | Progressive disclosure while creating items, visual inventory grid, search and filters | Folders, custom fields, tags, item photos and scanning appear in the [store listing](https://apps.apple.com/app/id529353551). Progressive disclosure could not be confirmed | Add Product shows required fields first and reveals optional ones (serial, warranty, return, tax) on demand |
| iMaintain | Consumer-first asset management, web-first access | **Not reconciled.** The only listing found under this name describes an industrial maintenance and CMMS app ([listing](https://apps.apple.com/app/6748581405)); imaintain.ai itself could not be opened | LIFTO stays web-first by design; no claim is made about this product |
| Scanlily | Structured warranty attributes, QR privacy controls, document organisation | Not found in search; unverified | LIFTO defines its own structured warranty fields (months, start, end, source) and QR allow-list |
| VaultlyKeep | Warranty countdown indicators, return-window tracking | An [Indie Hackers post](https://www.indiehackers.com/product/vaultlykeep) describes a browser-based product that keeps receipts, purchase details, warranty information and return windows with each purchase. The countdown interface could not be confirmed. Other apps also track return deadlines ([example](https://apps.apple.com/us/app/-/id6754895555)) | Countdown chips on cards; `returnWindowEndDate` captured at save, tracked and reminded in P1 |

The patterns are adopted as ideas only. No layouts, copy or assets are taken from any product.

## 4. Recommended UI/UX Direction

**Direction: calm, document-like and precise, closer to a well-kept ledger than a dashboard of widgets.** Trust comes from clarity, spacing and restraint.

### Design system

| Token | Decision |
| --- | --- |
| Theme | Light by default; off-white page (`#F7F8FA`), white surfaces, 1px neutral borders, soft shadow only on raised layers |
| Primary | Navy (`#1E3A8A` range) for primary actions and active navigation; a lighter blue tint for selected states |
| Status colours | Green for active warranty, amber for expiring within 30 days, red for expired, neutral grey for unknown. Always paired with a text label, never colour alone |
| Typography | One sans family (Inter or system UI stack), scale 12 / 14 / 16 / 20 / 28; tabular numerals for prices and dates |
| Spacing and radius | 4px grid; 8px for controls, 12px for cards |
| Icons | Lucide React, one stroke weight, used only where they carry meaning |
| Motion | 150ms fades and focus transitions only; no decorative animation |
| Imagery | The user’s own product photos and invoice thumbnails; a category glyph on a neutral tile when no photo exists |

Tailwind implements this through a `theme.extend` config (colours, fonts, radii), so the design system lives in one file.

### Key screens and patterns

- **Dashboard:** three summary figures computed from real data (products, active warranties, expiring within 30 days), an “expiring soon” list, and recent products. No placeholder statistics; with no data the page shows the first-product prompt instead.
- **My Products:** responsive card grid on desktop, single-column rows on phones. Each card shows photo, name, brand and model, purchase date, price and a warranty status chip. Search box, category filter, warranty-status filter, sort.
- **Add Product (the hero flow):** a single full-screen flow with three steps and a visible step indicator: Capture, Review, Saved. Primary buttons are large and thumb-reachable on phones.
- **OCR Verification:** two panels on desktop (invoice image on the left, form on the right); stacked with a collapsible image on phones. Fields extracted with low confidence are marked “Check this”; fields not found are empty, never guessed.
- **Product Details:** header (photo, name, status chip), tabs for Overview, Invoice, Warranty, Service, Timeline. Tabs for P1 features appear when those features ship, not before.
- **Empty states:** every list explains what belongs there and offers one action (“Add your first product from an invoice”).
- **Onboarding:** none beyond a three-line intro on the first empty dashboard. The first successful invoice capture is the onboarding.

### Navigation

Desktop: left sidebar (Dashboard, My Products, Documents, Settings) with a persistent Add Product button. Mobile: bottom tab bar with a centred Add action; the sidebar is not used on phones. Public routes (landing, login, register) use a separate minimal layout.

### Accessibility and quality bars

WCAG AA contrast, visible focus rings, 44px minimum touch targets, labelled form fields, error text tied to inputs, `prefers-reduced-motion` respected.

### Avoid list (enforced in review)

No gradient heroes, glass effects, decorative blobs, fake counts or testimonials, stock imagery of people, or sections that do not map to a working feature.

### Revision 2: product cards, health indicator and creation flow

**My Products is a visual grid.** One column on phones, two on tablets, three to four on desktop. Cards are rectangular with a 4:3 image area so photos, invoice thumbnails and category glyphs all fit.

| Card element | Rule |
| --- | --- |
| Image | User photo, else the invoice thumbnail, else a category glyph on a neutral tile |
| Name | One line, truncated; brand and model on the line below in secondary text |
| Purchase date | Small, locale-formatted |
| Warranty line | One short sentence such as “Warranty: 14 months left” or “Warranty ended Mar 2026”; never red by itself |
| Next service | Shown only when a plan exists, for example “Service due 12 Sep” |
| Health indicator | Corner dot, status badge with icon and word, and a subtle coloured border (1.5px at reduced opacity); a tooltip or tap gives the reason in plain words |

Cards stay light: at most four lines of text, no tables, no secondary buttons. Actions live on the product page.

**Health indicator treatment.** Four states, always shown as colour plus icon plus label:

| State | Label | Icon | Colour use |
| --- | --- | --- | --- |
| Green | Healthy | Check | Subtle green border and dot |
| Yellow | Needs attention | Clock | Subtle amber border and dot |
| Red | Action required | Alert | Subtle red border and dot |
| Grey | Pending | Dashed circle | Neutral border; used while OCR runs or data is too thin |

The card also shows the main reason (“Invoice not yet verified”, “Service overdue by 9 days”). The rules are in section 26.

**Verification screen details.** The original invoice is shown in its own panel and is never altered by edits. Each field can be corrected, filled in, or cleared (“Remove value”); cleared fields stay empty. Fields the OCR filled show their confidence. A single **Confirm and save** action marks the product verified.

**Progressive disclosure on Add Product.** Step 1 captures the file. Step 2 shows the essential fields (name, purchase date, price, seller) first, then expandable groups for identification (brand, model, serial), warranty and return window, and tax details. Empty optional groups never block saving.

**Dashboard quick actions.** Three tiles: Add product, Expiring soon (warranty and return windows), Needs attention (yellow and red products).

## 5. Functional Requirements

IDs are stable so tests and tickets can reference them. Stage column: A = initial release, B = production.

| ID | Requirement | Stage |
| --- | --- | --- |
| FR-1 | The user can see all saved products as cards with search, category filter and sort | A |
| FR-2 | The user can add an invoice by taking a photo (on supported mobile browsers) or choosing a JPG, PNG, WebP, HEIC or PDF file | A |
| FR-3 | The system downscales and normalises the image before OCR and keeps the original file untouched | A |
| FR-4 | The system extracts text and proposes: product name, brand, model, category, purchase date, price, seller, invoice number, warranty details | A |
| FR-5 | Proposed values appear in an editable form with per-field confidence; nothing is saved without the user’s confirmation | A |
| FR-6 | Invoices with several line items let the user choose which items to create as products, or create several at once | A (basic), B (refined) |
| FR-7 | The system handles OCR failure, unreadable images and unsupported files with clear messages and a manual-entry fallback | A |
| FR-8 | The user can save the product with its original invoice and reopen both later | A |
| FR-9 | The user can edit and delete products; deleting removes the stored invoice too | A |
| FR-10 | The product page shows details, the original invoice (image or PDF viewer, download) and a warranty status | A |
| FR-11 | Data persists across reloads in IndexedDB; preferences in LocalStorage; the user can export and import a backup file | A |
| FR-12 | The user can register, log in, log out and reset a password | B |
| FR-13 | Products and documents are stored per user in the cloud; a user can reach only their own data | B |
| FR-14 | Local data can be uploaded to the account once, after login | B |
| FR-15 | The user can record service and repair events with cost, date, provider and attachments | B |
| FR-16 | A product timeline combines purchase, warranty, service and other events in date order | B |
| FR-17 | Dashboard analytics: spend by category, upcoming warranty expiries, service costs | B |
| FR-18 | Reminders (warranty expiry, service due) with in-app display and email through Nodemailer | B (in-app), later (email) |
| FR-19 | A QR-based Digital Product Passport with private-by-default sharing and revocable links | Later |

### Non-functional requirements

| Area | Target |
| --- | --- |
| Mobile browsers | Current iOS Safari, Chrome for Android; core flow tested on both |
| Performance | Interactive in a few seconds on a mid-range phone; OCR runs in a Web Worker so the UI never freezes |
| Privacy | In Stage A, invoices never leave the device; in Stage B, files are private and access is authenticated |
| Reliability | Every write is validated; failures show an actionable message and leave existing data intact |
| Maintainability | UI never imports storage or OCR code directly; only service interfaces |

### Requirements added in revision 2

| ID | Requirement | Stage |
| --- | --- | --- |
| FR-20 | Manual product entry always works and is the fallback for every OCR failure | A |
| FR-21 | The system also captures serial number, tax information (amount, seller tax ID), warranty start and end dates, and return deadline, where present or entered | A |
| FR-22 | Warranty end and return deadline are calculated when enough information exists, and the source (user, invoice or computed) is recorded | A |
| FR-23 | A SHA-256 hash of the original file is computed in the browser at ingestion and stored with size, MIME type and upload time | A |
| FR-24 | The original file cannot be edited; replacing an invoice creates a new document that supersedes the old one | A |
| FR-25 | Users can re-check a document’s integrity; the result and every change are recorded in an audit history | A (record and check), B (server copy) |
| FR-26 | Each product shows warranty, service, document-integrity and overall attention status, calculated by configurable rules | A |
| FR-27 | The app warns when browser storage is nearly full or not persistent, and offers backup export | A |
| FR-28 | Return-window tracking with countdown and reminders | B |
| FR-29 | Maintenance schedules (interval, next due date) and reminders | B |
| FR-30 | Issuer authenticity verification through supported sources, never claimed for unsupported invoices | Later |
| FR-31 | Passport views never expose raw invoices, purchase prices, addresses or other private data by default | Later |

## 6. Feature Prioritization

P0 is the invoice-to-product loop plus the information needed to protect and understand a product. The classification follows the final product vision; moves from the first version are marked.

| Tier | Feature | Depends on | Notes |
| --- | --- | --- | --- |
| P0 | Product inventory (visual cards, search, filters) | Data layer | Card and health design in sections 4 and 26 |
| P0 | Invoice capture: camera photo, image upload, PDF upload | Browser file and camera APIs | PDFs are stored and previewed; embedded text is read when present |
| P0 | OCR extraction (optional assist) | Capture | Single image in the browser; never blocks creation |
| P0 | Verification screen | OCR or manual entry | Mandatory step before saving |
| P0 | Product creation | Data layer | Repository interface |
| P0 | Original invoice preservation, with SHA-256 at ingestion | Data layer, Web Crypto | Moved up: hash is cheap at ingestion and impossible to add later for existing files |
| P0 | Product details | Data layer | Overview and invoice tabs |
| P0 | Warranty information (dates, source, calculated end) | Product fields | Moved up from P1: information only; alerts stay P1 |
| P0 | IndexedDB persistence, backup export, quota and persistence warnings | None |  |
| P0 | Product health indicator | Warranty, service, integrity data | Moved up; rules engine in section 26 |
| P1 | Backend integration and MongoDB persistence | Phase 6 |  |
| P1 | User authentication | Backend | JWT and bcryptjs |
| P1 | Service logs and maintenance schedule | Products |  |
| P1 | Return-window tracking | Product fields | Deadline is captured in P0 when known; countdown and alerts are P1 |
| P1 | Maintenance reminders | Service data, ReminderLogs | In-app first |
| P1 | Document integrity verification (re-check, audit view) | Documents, hash | Hash recorded in P0; user-facing re-check and history here |
| P1 | Product timeline | Events | Derived |
| P2 | QR Digital Product Passport | Cloud storage, QRPassports | Privacy defaults in section 19 |
| P2 | Public/private sharing | Passport | Revocable links |
| P2 | Issuer verification integrations | Integrity model | Only for sources that exist, such as GST e-invoice verification |
| P2 | Automated email notifications | ReminderLogs, Nodemailer, scheduler |  |
| P2 | Advanced analytics | Stable data | Basic counts remain in P0 and P1 dashboards |
| P2 | Insurance claim exports, resale readiness | Service and integrity history |  |
| P2 | Family sharing, native mobile app | Stable API |  |

**Implementation order:** local P0 first, then backend and authentication, then service, return-window, reminders, integrity UI and timeline (P1), then P2 starting with email notifications because they reuse reminder data.

**Why warranty status is cheap:** it is computed from dates already in the P0 model, so the status chip ships with the first release.

## 7. Technology Stack and Rationale

The established stack is kept in full. Added libraries are small, single-purpose and replaceable.

### Core stack: why each piece, and what was considered

| Technology | Role in LIFTO | Why it fits | Alternatives considered |
| --- | --- | --- | --- |
| React | UI components for all screens; the same SPA in both stages | Component model suits cards, forms and tabs; huge ecosystem; the UI is identical in Stage A and B | Vue or Svelte: fine, but would abandon the established stack. Next.js: server rendering is not needed for an authenticated app and it adds a server runtime |
| Tailwind CSS | Design tokens and styling | Utility classes keep spacing and colour consistent; the design system lives in one config | CSS modules or a component kit: more files or a heavier visual identity to override |
| React Router | Public and authenticated routes, nested layouts | Standard for SPAs; supports route guards | TanStack Router: unnecessary change |
| Axios | HTTP client for `ApiRepository` | Interceptors give one place for the JWT header and 401 handling | `fetch`: viable; Axios chosen because it is part of the established stack |
| Lucide React | Icons | Consistent stroke set, tree-shakeable | Heroicons, Font Awesome |
| Node.js and Express.js | REST API, middleware pipeline | Minimal, well understood, one language across the project | Fastify or NestJS: more structure than a small team needs now |
| MongoDB and Mongoose | Persistence and schema validation | Product records are naturally documents with variable fields (category-specific attributes); Mongoose adds validation, indexes and relationships | PostgreSQL: strong for relations and reporting, but would replace the established database. The data here is document-shaped and per-user, so there is no requirement a relational database uniquely satisfies |
| JWT and bcryptjs | Stateless authentication; password hashing | JWT works for a web app now and a native app later; bcryptjs is pure JavaScript, so installs never fail on build tools | Sessions: need server-side storage. Argon2: stronger by default, but bcrypt is the established choice and adequate with a sound cost factor |
| Multer | Parse multipart invoice uploads | The standard Express middleware; supports size and type limits | Busboy directly: more code for no gain |
| Nodemailer | Transactional email (password reset, reminders) | Provider-agnostic SMTP | Provider SDKs: lock-in |
| QR code library (`qrcode`) | Generate passport QR codes | Small, runs in Node or browser | None needed |

### Supporting libraries (small additions)

| Library | Purpose | Why |
| --- | --- | --- |
| Vite | Dev server and build | Fast builds; the standard React toolchain |
| Dexie | IndexedDB wrapper | Typed tables, indexes and transactions without raw IndexedDB boilerplate (`idb` is the lighter alternative) |
| Tesseract.js | In-browser OCR | Free, private, no server. It reads images only, so PDFs need pdf.js first ([project README](https://raw.githubusercontent.com/naptha/tesseract.js/master/README.md)) |
| pdf.js (`pdfjs-dist`) | Render PDF pages to a canvas for OCR and preview | Closes the PDF gap above |
| browser-image-compression | Downscale photos before OCR and storage | Phone photos are large; smaller images OCR faster |
| Zod | Schemas shared by frontend forms and backend validation | One definition of a valid product |
| React Hook Form | Form state for the review screen | Handles many editable fields without re-render cost |
| TanStack Query | Async data cache | Repositories are async in both stages, so one caching layer serves both |
| Helmet, `express-rate-limit`, `cors` | API hardening | Standard Express security middleware |
| Pino or Morgan | Logging | Structured request logs |

**Deliberate non-additions:** no Redux (Context plus TanStack Query is enough), no GraphQL, no message queue, no microservices, no TypeScript requirement (recommended, but a team decision; Zod provides runtime safety either way).

### How to defend the choices in one paragraph

The stack was set before this design and fits the problem: a document-shaped, per-user dataset; a UI-heavy product; and a need to start without a server. React and Tailwind give a consistent interface, Express and MongoDB give a simple API and flexible records, and the repository pattern makes the storage choice a deployment detail. The only extra tools are for things the browser does not do alone (OCR, PDF rendering, IndexedDB ergonomics).

### Revision 2 stack notes

The established stack is unchanged. Confirmed supporting pieces, with roles:

| Piece | Role | Note |
| --- | --- | --- |
| Tesseract.js | Optional browser OCR for single images (Stage A, and default in Stage B unless the user retries on the server) | Unchanged |
| Dexie | IndexedDB wrapper for products and invoice Blobs | Retained. The brief allows “a wrapper such as idb”; Dexie is kept for its indexes, multi-entry queries and versioned migrations. `idb` is smaller and equally valid; switching touches only `data/local` because the repository interfaces hide the wrapper |
| pdf.js | Preview PDFs and read their embedded text (Stage A) | Not used to rasterise pages for OCR on mobile |
| Web Crypto API | SHA-256 of the original file (`crypto.subtle.digest`) | Built into browsers; no dependency |
| `qrcode` | Passport QR images | P2 |
| S3-compatible client (AWS SDK v3 `client-s3`) | Backend access to Cloudflare R2 and signed URLs | Stage B only |
| Azure Document Intelligence or AWS Textract SDK | Backend invoice-specific OCR adapters | Stage B only, behind `OcrProvider` |

## 8. Stage A Architecture

**Stage A is a static React site that stores everything on the user’s device.** It needs no server, no database and no paid service, so it can be hosted free and used immediately.

### Layers (top to bottom)

1. **Pages and components** render UI and call hooks. They never import Dexie, Tesseract or Axios.
2. **Hooks and services** (`useProducts`, `useInvoiceScan`, `ProductService`) hold use-case logic: validate, call repositories, build the product from an OCR draft.
3. **Repository interfaces** define storage operations: `ProductRepository`, `DocumentRepository`, `SettingsRepository`.
4. **Implementations:** `LocalProductRepository` and `LocalDocumentRepository` using Dexie. Stage B adds `ApiProductRepository` and `ApiDocumentRepository` using Axios.
5. **A factory** (`createRepositories(config)`) selects the implementation from an environment value.

### Repository contract (shape only)

```text
ProductRepository
  list(query)            -> Page<Product>
  get(id)                -> Product | null
  create(input)          -> Product
  update(id, patch)      -> Product
  remove(id)             -> void

DocumentRepository
  add(productId, file, meta) -> Document
  getMeta(id)                -> Document
  getFile(id)                -> Blob            // Stage B: authenticated download
  listByProduct(productId)   -> Document[]
  remove(id)                 -> void
```

All methods are async and return plain objects, so the UI cannot tell which implementation it is using. Errors are normalised to a small set (`NotFound`, `Validation`, `Storage`, `Network`, `Unauthorized`) so error handling is identical in both stages.

### Stage A data stores

| Store | Technology | Contents |
| --- | --- | --- |
| Product records | IndexedDB (Dexie table `products`) | Product fields, OCR metadata, timestamps |
| Invoice files | IndexedDB (Dexie table `documents`, Blob column) | The original file plus a small thumbnail |
| Preferences | LocalStorage | Theme, last-used category, dismissed hints, currency |

Large binaries never go in LocalStorage: it is small, synchronous and stores strings only.

### Limits of browser-local data (must appear in documentation and in the UI)

- Data lives in one browser on one device. It does not sync, and another phone or browser sees nothing.
- Clearing site data, uninstalling a browser or using private browsing deletes it. Browsers may also evict data under storage pressure unless persistence is granted; the app calls `navigator.storage.persist()` and shows the result.
- Some mobile browsers limit storage for sites that are rarely visited; installing LIFTO as a home-screen app improves this but is not a guarantee.
- Storage is not encrypted at rest and is readable by any script on the same origin, so there is no multi-user security. Anyone using the same browser profile can see the data.
- It is not a backup. The app therefore provides **Export backup** (JSON plus files in a ZIP) and **Import backup** from the first release, and warns users before destructive actions.

### Stage A on mobile

Add Product uses a file input with `accept="image/*,application/pdf"` and a second input with the `capture="environment"` hint for a direct camera shot. The capture hint works on Android and iOS and is ignored on desktop; on Android it can remove the option to pick an existing picture, so both buttons are offered ([web.dev](https://web.dev/media-capturing-images/?hl=nl)). A live in-page camera preview via `getUserMedia` is not needed for Stage A; it needs HTTPS and permission prompts and adds failure modes without improving the P0 flow.

### Optional: a minimal backend inside the first development window

If time allows, the simplest integration keeps the frontend untouched: build Express with `POST /auth/register`, `POST /auth/login`, `GET/POST/PATCH/DELETE /products` and `POST /products/:id/documents` (Multer to object storage), then set `VITE_DATA_MODE=api`. This is recommended **after** the local flow is solid rather than inside the one-day MVP, because the invoice loop gains nothing from it and auth adds scope (sections 21 and 22).

### Revision 2: Stage A policies

1. **Manual entry always works.** Add Product offers Choose file, Take photo and Enter manually side by side. Every OCR problem leads to the same editable form, so product creation is never blocked.
2. **Browser OCR is an optional assist for single images.** It starts after an image is chosen, shows progress, can be cancelled with **Skip and enter manually**, and leaves the product in the grey Pending state until the user confirms.
3. **PDFs are stored, previewed and hashed. Embedded text is read when present.** pdf.js extracts the text layer from the first few pages, which is cheap and works for most digital invoices. Pages are not rasterised for OCR on mobile; a scanned PDF falls back to manual entry or to photographing the page. Server OCR in Stage B handles scanned PDFs.
4. **The hash is taken first.** SHA-256 is computed on the original bytes before any resizing or conversion. Resized copies exist only for OCR and thumbnails and are never stored as the invoice.
5. **Storage warnings.** The app reads `navigator.storage.estimate()` and requests `navigator.storage.persist()`. It warns in Settings and in the Add flow when usage passes about 80 percent of the quota or persistence is refused, and a failed write shows a specific “storage is full” message while leaving existing data intact (writes use transactions).
6. **Backup prompts.** After a set number of new products, or a month without a backup, the app suggests exporting; the date of the last backup is a LocalStorage preference.

The data-access boundaries, repository contract and limits of local storage described above are unchanged.

## 9. Stage B Production Architecture

**Stage B keeps the same React app and adds an Express API in front of MongoDB, object storage for files, and authentication.** The UI components, routes and user journeys are unchanged; only the repository implementations and an auth layer are new.

### What changes and what does not

| Concern | Stage A | Stage B |
| --- | --- | --- |
| Product records | IndexedDB | MongoDB through Express and Mongoose |
| Invoice files | IndexedDB Blobs | Object storage (S3-compatible) behind a `StorageProvider`; metadata in MongoDB |
| Identity | None (single device) | Register and login; JWT access token plus refresh token |
| OCR | Browser (Tesseract.js) | Browser by default; optional server `OcrProvider` for hard documents |
| Reminders | In-app computation | In-app plus Nodemailer email through a scheduled job |
| Sharing | None | QR passport with revocable tokens |
| Repository implementation | `Local*` | `Api*` (same interfaces) |

### Backend shape: modular monolith

One Express process with feature modules (`auth`, `products`, `documents`, `invoices`, `service-logs`, `reminders`, `passport`, `users`). Each module has routes, controller, service and model; modules talk through service calls, not each other’s models. A module can later be split out if a real scaling reason appears; none is expected soon.

### Request path

Browser (React) calls `https://api...` with `Authorization: Bearer <access token>` through an Axios instance. Express applies, in order: security headers, CORS allow-list, rate limiter, body parsing, authentication, ownership check, validation, controller, service, Mongoose. Errors flow to one central error handler that returns a consistent JSON shape.

### Files in Stage B

Invoices are uploaded with Multer using **memory storage** (size-capped), validated by real file signature, then streamed to object storage under `users/{userId}/products/{productId}/{documentId}`. MongoDB stores only metadata (`storageKey`, size, MIME type, checksum). Files are served through an authenticated Express route that streams the object, or through short-lived signed URLs; the bucket itself is never public. Local disk is not used because free hosts reset it between deploys.

### Transition from Stage A

1. Ship Stage B API behind the same repository interfaces.
2. Add login and register screens (already in the route map, hidden in Stage A).
3. On first login, offer **Upload my local products** (section 18), then keep working in API mode.
4. Keep the local repository for an offline-read cache or retire it; either way the UI code is unchanged.

A user can keep using Stage A without an account indefinitely; the cloud is an upgrade, not a requirement.

### Revision 2: Stage B changes

- **Backend OCR through Express.** Extraction runs on the server so API credentials never reach the browser. `POST /invoices/extract` calls an interchangeable `OcrProvider` adapter and returns an `InvoiceDraft`. Invoice-specific extraction is preferred over raw text OCR (comparison in section 12). Browser OCR remains available as the free, private option.
- **Cloudflare R2 for original files.** The bucket is private. Cloudflare’s pricing page lists a free monthly allowance of 10 GB stored, 1 million Class A and 10 million Class B operations, with no egress fees ([R2 pricing](https://developers.cloudflare.com/r2/pricing)); confirm before launch. Any S3-compatible store can replace it behind `StorageProvider`.
- **Short-lived signed URLs for downloads.** After the ownership check, Express returns a signed URL that expires in minutes; the app never exposes a permanent file URL. Presigned URLs are an R2 feature ([Cloudflare](https://blog.cloudflare.com/r2-ga)).
- **Server-side hash check on upload.** The client sends its SHA-256; Multer receives the file in memory, the server recomputes the hash, and a mismatch rejects the upload with `422 HASH_MISMATCH`. The server value is stored with `uploadedAt`.
- **Integrity re-checks.** An authenticated endpoint re-reads the stored object, recomputes SHA-256 and compares it with the recorded value; results go to `Document.integrity` and the audit history.
- **Reminders from dates.** A scheduled job derives due reminders from product dates and settings, then writes `ReminderLogs` (one per product, kind, date and channel) before sending.
- **Passport views** are served by Express from the allow-listed fields only and never contain signed file URLs.

## 10. Mermaid System Architecture

The diagrams are Mermaid source so they can be pasted into the repository documentation unchanged.

### 10.1 High-level architecture, Stage A and Stage B

```mermaid
flowchart TB
  subgraph Client["React + Tailwind SPA (identical in both stages)"]
    UI["Pages and components"]
    SVC["Hooks and services"]
    REPO["Repository interfaces"]
    OCR["OcrProvider interface"]
    UI --> SVC --> REPO
    SVC --> OCR
  end

  subgraph StageA["Stage A: on-device"]
    LREPO["LocalRepository (Dexie)"]
    IDB[("IndexedDB: products + invoice Blobs")]
    LS[("LocalStorage: preferences")]
    TESS["Tesseract.js + pdf.js (Web Worker)"]
    LREPO --> IDB
  end

  subgraph StageB["Stage B: cloud"]
    AREPO["ApiRepository (Axios + JWT)"]
    API["Express REST API"]
    MONGO[("MongoDB Atlas")]
    OBJ[("Object storage: invoice files")]
    MAIL["Nodemailer to SMTP provider"]
    SOCR["Optional server OCR provider"]
    AREPO --> API
    API --> MONGO
    API --> OBJ
    API --> MAIL
    API -.-> SOCR
  end

  REPO -->|"Stage A"| LREPO
  REPO -->|"Stage B"| AREPO
  OCR -->|"default"| TESS
  OCR -.->|"optional, Stage B"| API
  SVC --> LS
```

### 10.2 Backend module structure (Stage B)

```mermaid
flowchart LR
  Req["HTTP request"] --> MW["helmet, cors, rate limit, body parser"]
  MW --> AUTH["auth middleware: verify JWT"]
  AUTH --> OWN["ownership guard"]
  OWN --> VAL["Zod validation"]
  VAL --> CTRL["Controller"]
  CTRL --> SVCB["Service"]
  SVCB --> MODEL["Mongoose model"]
  SVCB --> STORE["StorageProvider"]
  SVCB --> MAILS["Mail service"]
  MODEL --> DB[("MongoDB")]
  STORE --> OBJ2[("Object storage")]
  CTRL --> ERR["Central error handler"]
```

### 10.3 Authentication flow

```mermaid
sequenceDiagram
  participant U as User (React)
  participant A as Axios instance
  participant S as Express API
  participant D as MongoDB
  U->>S: POST /auth/login (email, password)
  S->>D: find user by email
  S->>S: bcrypt.compare(password, hash)
  S-->>U: access token (short-lived) + refresh token (httpOnly cookie)
  U->>A: store access token in memory
  A->>S: GET /products (Authorization: Bearer access)
  S->>S: verify JWT, load userId
  S->>D: find products where userId = caller
  S-->>A: 200 products
  A->>S: request with expired access token
  S-->>A: 401 TOKEN_EXPIRED
  A->>S: POST /auth/refresh (cookie)
  S-->>A: new access token
  A->>S: retry original request
```

### 10.4 File storage flow (Stage B)

```mermaid
sequenceDiagram
  participant U as React
  participant S as Express + Multer
  participant V as File validator
  participant O as Object storage
  participant D as MongoDB
  U->>S: POST /products/:id/documents (multipart)
  S->>S: authenticate and verify product ownership
  S->>V: check size, MIME, file signature
  V-->>S: ok (sha256 recomputed and matches client) or reject
  S->>O: put users/{userId}/products/{productId}/{documentId}
  S->>D: insert Document metadata (storageKey, size, sha256, audit: ingested)
  S-->>U: 201 Document
  U->>S: GET /documents/:id/file
  S->>D: load Document, check userId
  S->>O: create short-lived signed URL
  S-->>U: signed URL (expires in minutes)
```

### 10.5 Deployment architecture

```mermaid
flowchart LR
  Dev["GitHub repository"] -->|"push"| CI["CI: lint + test + build"]
  CI --> FE["Static host: React build"]
  CI --> BE["Node host: Express API"]
  User["Browser or phone"] --> FE
  FE -->|"HTTPS + JWT"| BE
  BE --> ATLAS[("MongoDB Atlas")]
  BE --> OBJ3[("Object storage")]
  BE --> SMTP["SMTP provider"]
```

### 10.6 Document ingestion and integrity flow (revision 2)

```mermaid
flowchart TD
  A["Original file chosen or captured"] --> B["Compute SHA-256 on original bytes (Web Crypto)"]
  B --> C["Store original: IndexedDB Blob (A) or private R2 object (B)"]
  C --> D["Record sha256, size, MIME, filename, uploadedAt, audit: ingested"]
  D --> E["Make derived copy for OCR and thumbnail only"]
  E --> F["Extraction snapshot saved separately (Document.extraction)"]
  F --> G["User verifies and edits product fields (Product)"]
  G --> H["Product saved: verified = true"]
  C -. "later" .-> I["Integrity check: recompute hash and compare"]
  I -->|"match"| J["integrity: verified, audit entry"]
  I -->|"differs"| K["integrity: mismatch, audit entry, Action required"]
  I -->|"file not found"| L["integrity: file-missing, audit entry"]
  J -. "future, where a supported source exists" .-> M["Issuer verification (for example GST e-invoice IRN or QR)"]
```

### 10.7 Health indicator engine (revision 2)

```mermaid
flowchart LR
  P["Product data"] --> W["Warranty rule set"]
  P --> S["Service rule set"]
  D["Document integrity and verification state"] --> I["Integrity rule set"]
  P --> C["Completeness rule set"]
  W --> R["Dimension results with reasons"]
  S --> R
  I --> R
  C --> R
  CFG["Configurable thresholds (defaults + user settings)"] --> W
  CFG --> S
  R --> A["Attention resolver: green, yellow, red or grey"]
  A --> UI["Card badge, border, dot, reason text"]
  A --> F["List filters and dashboard counts"]
```

## 11. User Journey Diagram

The primary journey is the same in both stages; only the storage destination differs.

```mermaid
journey
  title Add a product from an invoice (mobile)
  section Start
    Open LIFTO: 4: User
    Tap Add Product: 5: User
  section Capture
    Take photo or choose file: 4: User
    Preview and retake if blurry: 3: User
  section Process
    Invoice is read on the device: 3: LIFTO
    Fields are proposed with confidence marks: 4: LIFTO
  section Verify
    Check highlighted fields and correct them: 4: User
    Choose items if the invoice lists several: 3: User
  section Save
    Save product and original invoice: 5: User
    See product detail with invoice attached: 5: User
  section Later
    Reopen the product and view the invoice: 5: User
```

### Journey as a state flow

```mermaid
stateDiagram-v2
  [*] --> Inventory
  Inventory --> Capture: Add Product
  Capture --> Preview: file chosen or photo taken
  Preview --> Capture: retake
  Preview --> Processing: use this image
  Processing --> Review: draft ready
  Processing --> Failed: unreadable or error
  Failed --> Capture: try another image
  Failed --> ManualEntry: enter details manually
  Review --> Saved: user confirms
  ManualEntry --> Saved: user confirms
  Saved --> ProductDetail
  ProductDetail --> Inventory
```

The manual-entry path means OCR failure never blocks saving a product.

### Revision 2: the full ownership journey

The primary journey extends past saving: **Purchase, Scan invoice, Extract, Verify, Save, Track, Protect.**

```mermaid
flowchart LR
  A["Purchase"] --> B["Scan invoice: camera, photo or PDF"]
  B --> C["Extract: optional OCR, or manual entry"]
  C --> D["Verify: edit, add, remove, confirm"]
  D --> E["Save: product, original invoice, hash, calculated dates"]
  E --> F["Track: warranty, return window, service, health status"]
  F --> G["Protect: integrity check, backups, later passport"]
  F -. "reminders" .-> F
```

Steps 1 to 5 are the first release. Tracking begins with warranty, return deadline and health status on the cards; service logs and reminders follow in P1. Protection starts with the recorded hash and backups and grows into integrity checks and the passport.

## 12. OCR Workflow

**Recommendation: Tesseract.js in the browser for Stage A, behind an `OcrProvider` interface, with a server-side provider added in Stage B only if measured accuracy requires it.** This keeps Stage A free and private and leaves a clean upgrade path.

### Option comparison

Pricing and limits come from third-party summaries dated 2026 and change often; confirm on each vendor’s page before committing.

| Option | Accuracy and strengths | Cost and free tier | PDF | Privacy | Integration effort |
| --- | --- | --- | --- | --- | --- |
| Tesseract.js (browser) | Strong on clean printed text, much weaker on blurry, skewed or multi-column input ([overview](https://dev.to/helloashish99/ocr-in-the-browser-how-tesseractjs-makes-pdf-text-extraction-free-5ab2)); returns text and word boxes, not invoice fields | Free | Not supported directly; render pages with pdf.js first ([FAQ](https://de.github.com/naptha/tesseract.js/blob/master/docs/faq.md)) | Image never leaves the device | Low; needs a parser written by us |
| Google Cloud Vision | General text detection | About $1.50 per 1,000 units, first 1,000 free ([comparison](https://resources.rework.com/tools/ai-data-infra/best-ocr-apis-2026)) | Yes | Sent to Google | Low; parser still ours |
| Google Document AI (invoice processor) | Returns structured invoice fields | Prebuilt processors listed around $10 per 1,000 pages ([ranking](https://andrew.ooo/answers/best-ocr-document-extraction-apis-2026-ranked/)) | Yes | Sent to Google | Medium; needs a cloud project and credentials |
| Azure Document Intelligence | Read and prebuilt invoice models | Read about $1.50 per 1,000 pages; free tier limited to 2 pages and 4 MB per document ([comparison](https://resources.rework.com/tools/ai-data-infra/best-ocr-apis-2026)) | Yes | Sent to Microsoft | Medium |
| OCR.space | Simple managed OCR | Free tier reported at 25,000 requests per month, 1 MB and 3 PDF pages per file ([free tools](https://www.edenai.co/es/post/top-free-ocr-tools-apis-and-open-source-models)) | Limited | Sent to a third party | Low |
| AWS Textract | Raw OCR plus expense analysis | About $0.0015 per page for text detection ([comparison](https://resources.rework.com/tools/ai-data-infra/best-ocr-apis-2026)) | Yes | Sent to AWS | Medium |

**Why Tesseract.js first:** it costs nothing, works with no backend, keeps invoices private on the device, and fits the Stage A requirement to avoid paid dependencies. **Its weakness is real:** it will be less accurate on poor phone photos and cannot understand invoice layout, so the design assumes imperfect text and puts the review form at the centre.

### Abstraction layer

```text
OcrProvider
  id: string
  supports(file) -> boolean
  recognize(image, options, onProgress) -> OcrResult   // lines, words, boxes, confidence

InvoiceParser
  parse(OcrResult, locale) -> InvoiceDraft

InvoiceExtractionService (use case)
  extract(file) -> InvoiceDraft          // preprocess -> recognize -> parse -> score
```

Providers: `TesseractProvider` (Stage A), `ServerOcrProvider` calling `POST /invoices/extract` (Stage B, optional). A cloud provider that already returns structured fields (such as an invoice processor) is wrapped by an adapter that outputs the same `InvoiceDraft`, so the review screen never changes.

### Pipeline

```mermaid
flowchart TD
  A["File chosen or photo taken"] --> B{"Type check"}
  B -->|"unsupported"| X1["Reject with message + manual entry"]
  B -->|"PDF"| C["pdf.js reads the embedded text layer (no page rasterising in Stage A)"]
  B -->|"image"| D["Fix EXIF orientation, downscale, grayscale + contrast"]
  C --> E["Recognize in Web Worker with progress"]
  D --> E
  E --> F{"Any usable text?"}
  F -->|"no"| X2["Failed: suggest retake or manual entry"]
  F -->|"yes"| G["Rule-based parser extracts fields and line items"]
  G --> H["Score each field: OCR confidence + rule strength"]
  H --> I["InvoiceDraft"]
  I --> J["Review form: user edits and confirms"]
  J --> K["Save product + original file"]
  K --> L["Keep OCR text and field sources for later search"]
```

### Parsing rules (Stage A parser)

| Field | Strategy |
| --- | --- |
| Invoice number | Keyword anchors (“Invoice No”, “Inv #”, “Bill No”) followed by an alphanumeric token |
| Purchase date | Several formats (DD/MM/YYYY, DD-MMM-YYYY, YYYY-MM-DD); anchors near “Date”; ambiguous day/month values are flagged for confirmation |
| Price | Prefer values near “Total”, “Grand Total”, “Amount”; support currency symbols and thousands separators; line-item price used when a single item |
| Seller | Top-of-document block, or text near “Sold by” and registration labels |
| Product name and model | Line-item rows (description, quantity, rate); model from tokens near “Model”, “Mdl”, or mixed letter-digit codes |
| Brand | Match against a brand dictionary that grows with user corrections; else left empty |
| Category | Keyword map from description (for example, “laptop” to Electronics) |
| Warranty | Patterns such as “N year(s) warranty” or “warranty: N months”; converted to months |

### Draft shape and trust

```json
{
  "fields": {
    "name":   { "value": "Example Air Purifier AP-300", "confidence": 0.62, "source": "line-item-1" },
    "brand":  { "value": "Example", "confidence": 0.80, "source": "brand-dictionary" },
    "purchaseDate": { "value": "2026-03-14", "confidence": 0.91, "source": "date-anchor" },
    "price":  { "value": 8499, "currency": "INR", "confidence": 0.88, "source": "total-anchor" },
    "warrantyMonths": { "value": null, "confidence": 0, "source": null }
  },
  "lineItems": [ { "description": "Example Air Purifier AP-300", "qty": 1, "amount": 8499 } ],
  "rawText": "...",
  "status": "needs-review"
}
```

Every draft starts as `needs-review`. Only an explicit **Save** by the user marks the product as user-confirmed (`verified: true` with `verifiedAt`). Fields below 0.5 confidence are highlighted; empty fields stay empty.

### Failure handling

| Case | Behaviour |
| --- | --- |
| Poor image (blur, glare, dark) | Mean confidence below a threshold: show “This photo is hard to read”, offer retake, still allow continue |
| Missing information | Fields stay empty; the form marks them optional or required per schema |
| Wrong extraction | User edits inline; corrections can feed the brand dictionary |
| Several products | Show detected line items with checkboxes; each selected line becomes a product sharing the same invoice document |
| Unsupported document | Type check and “no usable text” path lead to manual entry; the file can still be attached |
| Processing failure or timeout | Worker is terminated cleanly, error shown, input retained so the user can retry; no partial product is saved |
| Large files | Size limit applied before processing; images downscaled; PDFs limited to the first pages for OCR |

### Stage B scaling

Revision 2 supersedes this: browser OCR stays the free optional path, but Stage B adds server-side invoice extraction (see Revision 2 OCR decisions below). Add `POST /invoices/extract` (Multer, rate-limited, authenticated) for cases the user chooses to retry on the server, using either Tesseract on Node or a cloud invoice processor. Track field-level correction rates by provider to decide, with data, whether paid extraction is worth it.

### Revision 2 OCR decisions

**Stage A policy.** Manual entry is always available and never blocked by OCR. Browser OCR (Tesseract.js) runs only on a single image, is cancellable, and its output is a draft. PDFs are stored and previewed, and their text layer is read for the first few pages; no raster OCR of multi-page PDFs on mobile.

**Stage B policy.** Extraction goes through Express with credentials held on the server. An `OcrProvider` adapter interface lets the provider change without touching routes or the frontend. Invoice-specific extraction (line items, vendor, totals, dates) is preferred over plain text OCR. Results are always an `InvoiceDraft` with status `needs-review`, per-field confidence and source; nothing is saved as verified until the user confirms.

| Option | Fit for LIFTO | Cost (from sources found) | Accuracy and trade-offs |
| --- | --- | --- | --- |
| Tesseract.js (browser) | Free, private, works offline for single images | No usage cost | Plain text only; needs heuristics to find fields; weaker on photos with glare or skew; no PDF support |
| Azure AI Document Intelligence (prebuilt invoice) | Strong fit for invoice fields and line items | A free tier of about 500 pages per month was reported; one source also mentioned page and size limits, so treat as unreconciled. Prebuilt invoice paid price not verified here | Invoice-specific model returns structured fields with confidence; mixed results on Indian GST invoice layouts need testing |
| AWS Textract (AnalyzeExpense, or DetectDocumentText) | Good fit, with expense and invoice extraction | Detect text about $0.0015 per page; AnalyzeExpense has a 100 pages per month free tier for 3 months for new customers; its paid rate was not captured | Structured summary fields and line items; the free tier is temporary |
| Google Document AI (invoice parser) | Possible alternative | About $10 per 1,000 pages | Not in the shortlist; listed for comparison |

**Recommendation.** Ship the first release with browser OCR plus manual entry. Add one backend provider in P1 behind the adapter. Before choosing, run a small test set of real invoices (photos and PDFs, GST and non-GST, multi-item) through Azure prebuilt invoice and Textract AnalyzeExpense and compare field accuracy and cost; current prices must be confirmed on the vendor pages before commitment. This answers the open comment on browser-only OCR: cloud OCR is a supported, planned option but not required for the first release.

## 13. Database Architecture

**Seven collections: Users, Products, Documents, ServiceLogs, ProductTimelineEvents, QRPassports and ReminderLogs.** Records reference each other by ID. Only small, always-read-together data is embedded (the OCR extraction snapshot and the audit trail inside a Document). Revision 2 adds QRPassports and ReminderLogs and renames ServiceRecords to ServiceLogs; each addition is justified below.

```mermaid
erDiagram
  USER ||--o{ PRODUCT : owns
  USER ||--o{ DOCUMENT : uploads
  PRODUCT ||--o{ DOCUMENT : has
  PRODUCT ||--o{ SERVICE_LOG : has
  PRODUCT ||--o{ TIMELINE_EVENT : records
  PRODUCT ||--o| QR_PASSPORT : may_have
  PRODUCT ||--o{ REMINDER_LOG : tracks
  SERVICE_LOG ||--o{ DOCUMENT : attaches
  SERVICE_LOG ||--o| TIMELINE_EVENT : produces
  DOCUMENT ||--o| TIMELINE_EVENT : produces
```

### Separation of original, extracted and verified data

Three kinds of information are kept apart on purpose:

| Kind | Where it lives | Who can change it |
| --- | --- | --- |
| **Original file** (bytes, `sha256`, size, MIME type, upload time, storage key) | `Document` file fields; bytes in object storage or an IndexedDB Blob | Nobody. Immutable after ingestion. A replacement is a new Document that supersedes the old one |
| **Extracted metadata** (what OCR proposed, with confidence) | `Document.extraction` snapshot | Only the extraction process (a re-run replaces it and logs the event). Never edited by users |
| **User-confirmed product information** | `Product` fields | The user, through the verification screen and later edits |

Editing a product never touches the file or the extraction snapshot, so the original invoice and what the machine read from it stay available for comparison.

### Relationships

| Relationship | Implementation | Why |
| --- | --- | --- |
| One user, many products | `Product.userId` references `User`; index `{ userId, createdAt }` | Every query is scoped by user, which is also the authorization rule |
| One product, many documents | `Document.productIds` (an invoice can cover several products); `Product.primaryDocumentId` points at the main invoice | Multi-item invoices without duplicating files |
| One product, many service logs | `ServiceLog.productId`; attachments reference Document `clientId`s | Repairs have their own lifecycle and cost |
| Lifecycle events | `ProductTimelineEvent` with `refType` and `refId` back to the source | Derived read model; can be rebuilt |
| Optional passport | `QRPassport.productId`, at most one active per product | Token lifecycle (create, rotate, revoke) is independent of the product |
| Reminders | Computed from product dates and rules; `ReminderLog` records what was shown, sent, snoozed or dismissed | Avoids storing a reminder row for every future date |

### Why these seven, and why not more

- **QRPassports** is its own collection because a passport has its own token, visibility rules, expiry, revocation and view counts; embedding it in Product would mix private records with public-link state. It stays empty until P2.
- **ReminderLogs** exists to make reminders idempotent (one email per product, kind and date) and to remember snoozes and dismissals. Reminder *schedules* are derived from product dates, so there is no stored reminder per warranty.
- **No separate DocumentExtractions or DocumentAudit collections.** Each is one-to-one with a Document, small, and read with it. They can be split out later without changing the API if extraction history needs versions.

**Timeline design choice:** events are written by the service layer when a source record changes. One collection gives one ordered query per product; a rebuild script can regenerate events if rules change.

**IDs:** every record has a `clientId` (UUID, created on the client in Stage A) plus Mongo’s `_id`. A unique index on `{ userId, clientId }` prevents duplicates and makes re-uploads idempotent.

**Soft delete:** `deletedAt` on products, documents and service logs so deletions are recoverable and can propagate. A permanent purge removes object-storage files and leaves a final timeline entry.

## 14. MongoDB Schemas

Field tables with Mongoose-style definitions for the key collections. Timestamps (`createdAt`, `updatedAt`) are enabled on all. Date-only values (purchase, warranty, return, service) are stored as dates at midnight UTC and displayed in the user’s locale.

### 14.1 Users

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `name` | String | Yes | Trimmed, 1 to 80 characters |
| `email` | String | Yes | Lowercased, valid format, **unique** |
| `passwordHash` | String | Yes | bcrypt hash; `select: false`; never returned |
| `emailVerified` | Boolean | No | Default `false` |
| `settings` | Object | No | `{ currency, locale, emailReminders, health: { warrantyExpiringDays: 30, returnWindowAlertDays: 7, serviceDueSoonDays: 14 } }`; the `health` values override the defaults in section 26 |
| `refreshTokens` | Array | No | `{ tokenHash, expiresAt, userAgent }` |
| `resetToken` | Object | No | `{ tokenHash, expiresAt }` |
| `lastLoginAt` | Date | No |  |

Indexes: unique `{ email: 1 }`.

### 14.2 Products (user-confirmed information)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUID) | Yes | Client-generated; unique per user |
| `userId` | ObjectId (User) | Yes | Set from the JWT, never from the request body |
| `name` | String | Yes | 1 to 120 characters |
| `brand`, `model` | String | No | Up to 80 characters each |
| `serialNumber` | String | No | Up to 80 characters |
| `category` | String enum | Yes | `electronics`, `appliance`, `furniture`, `vehicle`, `tools`, `fashion`, `other` |
| `purchaseDate` | Date | Yes | Not in the future |
| `purchasePrice` | Number | No | Min 0; with `currency` (3 letters, default `INR`) |
| `sellerName` | String | No | Up to 120 characters |
| `sellerTaxId` | String | No | For example a GSTIN; format-checked but not verified |
| `invoiceNumber` | String | No | Up to 60 characters |
| `taxAmount` | Number | No | Min 0 |
| `warrantyMonths` | Number | No | 0 to 240 |
| `warrantyStartDate`, `warrantyEndDate` | Date | No | If only the duration is known, start defaults to `purchaseDate` and end is computed; `warrantySource` records `user`, `invoice` or `computed` |
| `returnWindowDays`, `returnWindowEndDate` | Number, Date | No | End date taken from the invoice or computed from purchase date plus days when the user supplies the policy |
| `serviceIntervalMonths` | Number | No | Optional maintenance plan |
| `lastServiceDate`, `nextServiceDueDate` | Date | No | Recomputed when a maintenance ServiceLog is saved |
| `status` | String enum | Yes | `active`, `in-repair`, `sold`, `discarded`; default `active` |
| `primaryDocumentId` | String | No | `clientId` of the main invoice Document |
| `photoDocumentId` | String | No | Card image |
| `ocrStatus` | String enum | Yes | `none`, `pending`, `succeeded`, `failed`, `skipped`; summary copied from the Document |
| `ocrConfidence` | Number 0..1 | No | Summary only |
| `verified` | Boolean | Yes | `true` only after the user confirms the verification screen |
| `verifiedAt` | Date | No |  |
| `editedAfterOcr` | \[String\] | No | Field names the user changed from the OCR proposal (feeds parser improvement) |
| `healthSnapshot` | Object | No | `{ warranty, service, integrity, attention, computedAt }`, denormalised so lists can filter and sort server-side; always recomputable |
| `tags`, `notes` | \[String\], String | No | Max 10 tags; notes up to 2,000 characters |
| `members` | \[ObjectId\] | No | Reserved for family sharing |
| `deletedAt` | Date | No | Soft delete |
| `sync` | Object | No | `{ origin, clientUpdatedAt }` |

Indexes: unique `{ userId: 1, clientId: 1 }`; `{ userId: 1, deletedAt: 1, createdAt: -1 }`; `{ userId: 1, warrantyEndDate: 1 }`; `{ userId: 1, returnWindowEndDate: 1 }`; `{ userId: 1, nextServiceDueDate: 1 }`; `{ userId: 1, 'healthSnapshot.attention': 1 }`; `{ userId: 1, category: 1 }`; text index on `name`, `brand`, `model`, `tags` (always combined with `userId` in queries).

```js
const productSchema = new Schema({
  clientId: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  brand: { type: String, trim: true, maxlength: 80 },
  model: { type: String, trim: true, maxlength: 80 },
  category: { type: String, enum: CATEGORIES, required: true },
  purchaseDate: { type: Date, required: true },
  purchasePrice: { type: Number, min: 0 },
  warrantyStartDate: Date,
  warrantyEndDate: Date,
  returnWindowEndDate: Date,
  nextServiceDueDate: Date,
  primaryDocumentId: String,
  ocrStatus: { type: String, enum: OCR_STATUSES, default: 'none' },
  verified: { type: Boolean, default: false },
  deletedAt: Date
}, { timestamps: true });
productSchema.index({ userId: 1, clientId: 1 }, { unique: true });
```

```json
{ "clientId": "0b6f3c1e-...", "userId": "65f1...", "name": "Air Purifier AP-300", "brand": "Example",
  "model": "AP-300", "category": "appliance", "purchaseDate": "2026-03-14", "purchasePrice": 8499,
  "currency": "INR", "sellerName": "Sample Retail Pvt Ltd", "invoiceNumber": "INV-20417",
  "warrantyMonths": 24, "warrantyStartDate": "2026-03-14", "warrantyEndDate": "2028-03-14", "warrantySource": "invoice",
  "returnWindowEndDate": "2026-03-28", "serviceIntervalMonths": 6, "nextServiceDueDate": "2026-09-14",
  "primaryDocumentId": "d-91ac...", "ocrStatus": "succeeded", "ocrConfidence": 0.81, "verified": true,
  "healthSnapshot": { "warranty": "active", "service": "due-soon", "integrity": "verified", "attention": "yellow" } }
```

### 14.3 Documents (original file, extraction snapshot, integrity)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUID) | Yes | Client-generated |
| `userId` | ObjectId (User) | Yes | From JWT |
| `productIds` | \[String\] | No | Products this document relates to |
| `serviceLogId` | String | No | If attached to a service log |
| `documentType` | String enum | Yes | `invoice`, `warranty-card`, `manual`, `service-receipt`, `photo`, `other` |
| `originalFilename` | String | Yes | Sanitised, up to 200 characters |
| `mimeType` | String enum | Yes | `image/jpeg`, `image/png`, `image/webp`, `application/pdf` |
| `sizeBytes` | Number | Yes | Max 10 MB (configurable) |
| `sha256` | String (64 hex) | Yes | Computed on the **original bytes** at ingestion (browser Web Crypto in Stage A; recomputed on the server in Stage B) |
| `storageKey` | String | Yes | Object-storage path; never a public URL |
| `thumbnailKey` | String | No | Preview |
| `uploadedAt` | Date | Yes | Ingestion time, set by the server in Stage B |
| `status` | String enum | Yes | `active`, `superseded`, `deleted`; default `active` |
| `supersedesId` | String | No | The Document this one replaces |
| `extraction` | Object | No | `{ ocrStatus, ocrProvider, ocrConfidence, extractedAt, fields: { name: { value, confidence, source } ... }, lineItems: [...], rawTextRef }`; replaced only by a re-run |
| `integrity` | Object | Yes | `{ status: unchecked / verified / mismatch / file-missing, lastCheckedAt, lastComputedSha256 }` |
| `authenticity` | Object | No | `{ status: not-verified / verified / failed / not-applicable, method, checkedAt, reference }`; defaults to `not-verified`; populated only by a future issuer-verification integration |
| `audit` | \[Object\] | Yes | Append-only `{ at, action, actor, detail }`; actions: `ingested`, `linked`, `unlinked`, `integrity-verified`, `integrity-mismatch`, `extraction-run`, `superseded`, `deleted`; capped at 200 entries with older ones summarised |
| `deletedAt` | Date | No |  |

Immutability rules, enforced in the service layer and by the absence of any update route for file fields: `sha256`, `sizeBytes`, `mimeType`, `storageKey`, `uploadedAt` and `originalFilename` cannot change after creation. Only `productIds`, `documentType`, `status` and the integrity, authenticity, extraction and audit sub-objects change, and only through named service methods.

Indexes: unique `{ userId: 1, clientId: 1 }`; `{ userId: 1, productIds: 1 }`; `{ userId: 1, sha256: 1 }` (duplicate detection, not unique); `{ userId: 1, 'integrity.status': 1 }`.

```json
{ "clientId": "d-91ac...", "userId": "65f1...", "productIds": ["0b6f3c1e-..."], "documentType": "invoice",
  "originalFilename": "invoice-march.jpg", "mimeType": "image/jpeg", "sizeBytes": 1843200,
  "sha256": "9f2c...(64 hex)", "storageKey": "users/65f1.../products/0b6f.../d-91ac...", "uploadedAt": "2026-03-14T09:12:00Z",
  "extraction": { "ocrStatus": "succeeded", "ocrProvider": "tesseract-js", "ocrConfidence": 0.81 },
  "integrity": { "status": "verified", "lastCheckedAt": "2026-12-01T08:00:00Z" },
  "authenticity": { "status": "not-verified" },
  "audit": [ { "at": "2026-03-14T09:12:00Z", "action": "ingested", "actor": "user" } ] }
```

### 14.4 ServiceLogs

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUID) | Yes |  |
| `userId` | ObjectId (User) | Yes |  |
| `productId` | String | Yes | Must belong to the same user |
| `type` | String enum | Yes | `maintenance`, `repair`, `warranty-claim`, `inspection`, `upgrade` |
| `serviceDate` | Date | Yes |  |
| `provider` | String | No |  |
| `description` | String | Yes | Up to 1,000 characters |
| `cost` | Number | No | Min 0 |
| `coveredByWarranty` | Boolean | No |  |
| `outcome` | String enum | No | `resolved`, `pending`, `replaced`, `rejected` |
| `nextServiceDueDate` | Date | No | When set on a maintenance log, copied to the Product |
| `documentIds` | \[String\] | No | Receipts, job cards |
| `deletedAt` | Date | No |  |

Indexes: `{ userId: 1, productId: 1, serviceDate: -1 }`.

### 14.5 ProductTimelineEvents

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUID) | Yes |  |
| `userId` | ObjectId (User) | Yes |  |
| `productId` | String | Yes |  |
| `type` | String enum | Yes | `purchased`, `invoice-added`, `verified`, `warranty-started`, `warranty-ended`, `return-window-ended`, `service`, `repair`, `integrity-checked`, `passport-created`, `passport-revoked`, `ownership-change`, `sold`, `note` |
| `occurredAt` | Date | Yes | Real-world date, used for ordering |
| `title` | String | Yes | Up to 120 characters |
| `detail` | Object | No | Small payload |
| `refType`, `refId` | String | No | Source record |
| `system` | Boolean | Yes | `true` for generated events |

Indexes: `{ userId: 1, productId: 1, occurredAt: -1 }`; unique sparse `{ userId: 1, refType: 1, refId: 1, type: 1 }`.

### 14.6 QRPassports (P2, schema reserved now)

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUID) | Yes | Internal passport identifier |
| `userId` | ObjectId (User) | Yes |  |
| `productId` | String | Yes |  |
| `tokenHash` | String | Yes | SHA-256 of a random token of at least 128 bits; the raw token is shown once and never stored |
| `tokenPrefix` | String | No | First few characters, so owners can tell links apart |
| `visibility` | String enum | Yes | `private`, `link`; default `private` |
| `sharedFields` | \[String\] | Yes | Allow-list from `name`, `brand`, `model`, `warrantyStatus`, `integrityStatus`, `serviceSummary`. Defaults exclude price, seller address, invoice, serial number and owner identity |
| `expiresAt`, `revokedAt` | Date | No | Revoked or expired tokens return the same `404` as unknown ones |
| `lastViewedAt`, `viewCount` | Date, Number | No | Owner-visible |

Indexes: unique `{ tokenHash: 1 }`; `{ userId: 1, productId: 1 }`.

### 14.7 ReminderLogs

| Field | Type | Required | Validation and notes |
| --- | --- | --- | --- |
| `clientId` | String (UUID) | Yes |  |
| `userId` | ObjectId (User) | Yes |  |
| `productId` | String | Yes |  |
| `kind` | String enum | Yes | `warranty-ending`, `return-window-ending`, `service-due`, `document-attention` |
| `dueDate` | Date | Yes | The date being reminded about, copied at creation |
| `channel` | String enum | Yes | `in-app`, `email` |
| `status` | String enum | Yes | `shown`, `sent`, `snoozed`, `dismissed`, `done`, `failed` |
| `snoozedUntil`, `sentAt` | Date | No |  |
| `error` | String | No | Short code for failed sends |

Indexes: unique `{ userId: 1, productId: 1, kind: 1, dueDate: 1, channel: 1 }` (one log per reminder, which makes email sending idempotent); `{ status: 1, sentAt: 1 }`.

**Atlas free tier sizing:** about 512 MB and 100 operations per second ([MongoDB](https://www.mongodb.com/cloud/pricing)). All records are metadata; files live in object storage.

## 15. Frontend Architecture

**Feature-first folders with a strict dependency rule: pages and components may use hooks and services; only `data/` and `ocr/` touch Dexie, Axios or Tesseract.**

### Route map

| Route | Access | Page | Stage |
| --- | --- | --- | --- |
| `/` | Public | Landing | A |
| `/login`, `/register` | Public | Auth forms | B |
| `/app` | App shell | Dashboard | A |
| `/app/products` | App shell | My Products | A |
| `/app/products/new` | App shell | Add Product (entry) | A |
| `/app/products/new/scan` | App shell | Invoice Scanner | A |
| `/app/products/new/review` | App shell | OCR Verification | A |
| `/app/products/:id` | App shell | Product Details | A |
| `/app/products/:id/edit` | App shell | Edit Product | A |
| `/app/documents` | App shell | Documents | A (list), B (full) |
| `/app/settings` | App shell | Settings, backup, account | A |

In Stage A the `/app` routes are open (single local user) and login routes are hidden. In Stage B a `RequireAuth` wrapper redirects unauthenticated visitors to `/login` and returns them to the page they wanted.

### Layouts

`PublicLayout` (minimal header and footer) and `AppLayout` (sidebar on desktop, bottom tab bar on mobile, page header slot, toast region). The Add Product flow uses a focused `FlowLayout` with a step indicator and no sidebar.

### Folder structure

```text
lifto/
  frontend/
    index.html
    vite.config.js
    tailwind.config.js        # design tokens
    src/
      main.jsx
      app/
        App.jsx
        routes.jsx
        providers.jsx          # QueryClient, repositories, theme, toasts
        guards/RequireAuth.jsx
      layouts/
        PublicLayout.jsx
        AppLayout.jsx
        FlowLayout.jsx
      pages/
        Landing/  Login/  Register/  Dashboard/
        Products/  AddProduct/  Scanner/  Verify/
        ProductDetails/  EditProduct/  Documents/  Settings/
      features/
        products/   (components, hooks, schema.js)
        invoices/   (capture, preview, review-form, line-item-picker)
        documents/  (viewer, uploader)
        warranty/   (status.js, WarrantyChip)
        service/    (P1)
        timeline/   (P1)
        auth/       (P1)
      components/ui/          # Button, Input, Select, Card, Tabs, Dialog, Toast, Skeleton, EmptyState, StatusChip
      data/
        repositories/         # interfaces (JSDoc or TS types)
        local/                # Dexie db + Local*Repository
        api/                  # axios client + Api*Repository
        createRepositories.js # chooses implementation from env
        errors.js             # NotFound, Validation, Storage, Network, Unauthorized
      ocr/
        OcrProvider.js  TesseractProvider.js  ServerOcrProvider.js
        worker/               # Web Worker entry
        preprocess.js  pdfRender.js
        parser/               # fields, dates, prices, brands, categories
        InvoiceExtractionService.js
      lib/                    # format.js, dates.js, uuid.js, storage.js
      styles/index.css
    tests/
  backend/                    # Stage B (section 16)
  docs/                       # architecture, ADRs, API
```

### State management

| Kind of state | Tool |
| --- | --- |
| Server or stored data (products, documents) | TanStack Query over repositories; the same hooks work in both stages |
| Form state | React Hook Form with Zod resolvers |
| Add-product flow state (file, draft, selection) | A small React Context with a reducer, cleared on save or cancel |
| Auth (Stage B) | `AuthContext`; access token held in memory |
| UI preferences | LocalStorage via a `usePreference` hook |

No global store library is needed.

### Data access

Hooks such as `useProducts(query)` call `repositories.products.list(query)` through `RepositoriesContext`. Tests inject an in-memory repository. Switching stages changes only `createRepositories`.

### Error, loading and empty states

- **Errors:** repositories throw the normalised errors; a global boundary handles unexpected ones; field-level errors come from Zod and appear under inputs; storage-full and offline cases have specific messages.
- **Loading:** skeleton cards for lists, a progress bar with stage labels for OCR (“Preparing image”, “Reading text”, “Finding details”).
- **Empty:** each list has an `EmptyState` with a single next action.

### Form validation

One Zod `productSchema` (shared logic with the backend through a small `shared/` package or copied schema file) validates the review and edit forms: required name, category and purchase date; price non-negative; date not in the future; warranty months within range. Validation messages are written for users, not developers.

### Mobile and PWA notes

Responsive Tailwind breakpoints, viewport meta, safe-area padding for the bottom bar, and a web app manifest so users can install LIFTO to the home screen. A service worker for offline asset caching is optional and added after the P0 flow is stable; OCR language data is cached after first use so later scans work offline.

### Revision 2: frontend additions

| Addition | Location | Responsibility |
| --- | --- | --- |
| Health module | `features/health` | Pure rule functions that take a product, its primary document and settings, and return four dimension results (warranty, service, document integrity, attention) each with a state, a reason code and a human-readable reason. No React and no I/O, so the same code can run on the server in Stage B |
| Integrity feature | `features/integrity` | `hashFile` using Web Crypto SHA-256, verification of a stored document against its recorded hash, audit entry creation, and the integrity panel on the document screen |
| Product card components | `features/products/components` | `ProductCard`, `HealthBadge`, `HealthDot`, `WarrantyLine`, `NextServiceLine`; all read from a precomputed health result and never colour-only |
| Verification screen | `features/invoices/verify` | Editable fields with per-field confidence, original invoice preview beside the form, multi-product handling where extraction returns several items |
| Storage status | `features/settings/storage` | Quota and persistence status, warnings, backup export and import |
| Settings for rules | `features/settings` | Thresholds for warranty expiring, return alert and service due soon |

The card never computes health itself; it renders what the health module returns, which keeps card, list filters and dashboard counts consistent.

## 16. Backend Architecture

**Layers are strictly separated: routes declare, controllers translate HTTP, services hold business rules, models talk to MongoDB.**

### Folder structure

```text
backend/
  package.json
  .env.example
  src/
    server.js                 # starts HTTP server, connects DB
    app.js                    # builds Express app (testable without listening)
    config/
      env.js                  # validates environment variables with Zod
      db.js                   # Mongoose connection
      storage.js              # chooses StorageProvider
    middleware/
      auth.js                 # verifies JWT, sets req.user
      ownership.js            # loads resource, checks userId
      validate.js             # Zod schema runner
      upload.js               # Multer config + file signature check
      rateLimit.js
      errorHandler.js         # one JSON error shape
      notFound.js
    modules/
      auth/        auth.routes.js  auth.controller.js  auth.service.js  auth.schema.js
      users/       ...
      products/    products.routes.js  products.controller.js  products.service.js  Product.model.js  products.schema.js
      documents/   ...  Document.model.js
      invoices/    invoices.routes.js  invoices.service.js    # OCR extract (optional)
      service-logs/ ...
      reminders/   ...  reminders.job.js
      timeline/    ...
      passport/    ...
    providers/
      storage/     StorageProvider.js  S3Provider.js  LocalDiskProvider.js (dev only)
      ocr/         ServerOcrProvider.js
      mail/        mailer.js  templates/
    utils/         ApiError.js  asyncHandler.js  tokens.js  logger.js
  tests/
```

### Responsibilities

| Layer | Does | Does not |
| --- | --- | --- |
| Routes | Map method and path to middleware and a controller | Contain logic |
| Controllers | Read the request, call one service, shape the response | Query the database |
| Services | Business rules, ownership-scoped queries, timeline events, transactions where needed | Know about `req` or `res` |
| Models | Schema, validation, indexes | Business decisions |
| Providers | Wrap external systems (storage, OCR, mail) behind interfaces | Leak vendor types upward |

### Server setup

`app.js` registers `helmet`, a CORS allow-list from `CLIENT_ORIGIN`, JSON body limit (small), `cookie-parser`, request logging, the rate limiter, routers under `/api/v1`, the 404 handler and the error handler. `server.js` connects to MongoDB, then listens, and handles graceful shutdown.

### Authentication

`auth.service` hashes with `bcryptjs` (cost factor 12), issues a 15-minute access JWT and a longer refresh token stored hashed in the user record and sent as an `httpOnly`, `Secure`, `SameSite` cookie. `auth` middleware verifies the access token and sets `req.user = { id }`.

### Validation

Every route declares a Zod schema for `body`, `params` and `query`. Unknown fields are stripped, so clients cannot set `userId`, `verified` flags they should not control, or `_id`.

### Error handling

`ApiError(status, code, message, details)` is thrown anywhere; `errorHandler` converts it, Mongoose validation errors and Multer errors to a uniform body: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`. Stack traces appear only in development logs.

### File upload handling

Multer with memory storage and `limits: { fileSize: 10 MB, files: 5 }`, a MIME allow-list, then a **magic-byte check** (the first bytes must match the declared type) before the `StorageProvider` writes the file. Filenames are replaced with generated IDs; the original name is stored only as metadata after sanitising.

### OCR integration

`invoices.service.extract(file)` calls a `ServerOcrProvider` and returns an `InvoiceDraft`. It is optional, rate-limited tighter than other routes, and never writes products itself.

### Email integration

`mailer.js` wraps Nodemailer with SMTP credentials from the environment. Templates exist for password reset and reminder digests. Sending runs outside the request path and failures are logged and retried, never surfaced as errors to the user’s save action.

### Reminders job

A daily scan finds reminders where `status = scheduled` and `remindAt <= now`, marks them `sent` before sending to prevent duplicates, then emails. On a free host that sleeps, an in-process timer is unreliable, so the job is exposed as an authenticated endpoint called by an external scheduler (P2).

### Connecting the existing frontend

Add `ApiProductRepository` and `ApiDocumentRepository` that implement the same interfaces, one Axios instance with a base URL and a response interceptor for refresh, and set `VITE_DATA_MODE=api`. Response shapes in section 17 intentionally match the Stage A object shapes, so no component changes.

### Revision 2: backend additions

- **New modules:** `health` (shared rule functions used to compute `healthSnapshot` on write and nightly), `integrity` (hash verification and audit), `passports` (QR passport management and the public read route, P2), and `reminders` (derived due items and ReminderLogs).
- **Rename:** the folder `service-records/` becomes `service-logs/` to match the ServiceLogs collection.
- **Field naming:** ownership is enforced with `userId` everywhere; clients may send `clientId` but never `userId`.
- **Storage provider:** `StorageProvider` has an R2/S3-compatible implementation that issues short-lived signed URLs; no module streams private files through the API.

## 17. REST API Specification

**Stage A has no HTTP endpoints:** its “API” is the repository interface (section 8). Everything below is Stage B, grouped into **B1** (needed to connect the existing frontend: auth, products, documents) and **B2** (later features).

### Conventions

- Base path `/api/v1`; JSON bodies except file uploads (`multipart/form-data`).
- Auth column: **Public** or **JWT** (`Authorization: Bearer <access token>`). Every JWT route is scoped to the caller; accessing another user’s resource returns `404`, not `403`, so existence is not revealed.
- Lists accept `page` (default 1) and `limit` (default 20, max 100) and return `{ data: [...], page, limit, total }`.
- Success bodies return the resource directly (`{ data: {...} }`).
- Error body: `{ "error": { "code", "message", "details"? } }`.
- Common errors on every JWT route: `401 UNAUTHENTICATED` or `TOKEN_EXPIRED`, `429 RATE_LIMITED`, `500 INTERNAL`.

### Authentication

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /auth/register` | Public | `{ name, email, password }` (password at least 10 characters) | `201 { user, accessToken }` and refresh cookie | `400 VALIDATION_ERROR`, `409 EMAIL_TAKEN` | B1 |
| `POST /auth/login` | Public | `{ email, password }` | `200 { user, accessToken }` and refresh cookie | `400`, `401 INVALID_CREDENTIALS` (same message for unknown email and wrong password) | B1 |
| `POST /auth/refresh` | Refresh cookie | none | `200 { accessToken }`; refresh token rotated | `401 REFRESH_INVALID` | B1 |
| `POST /auth/logout` | JWT | none | `204`; refresh token revoked | none | B1 |
| `POST /auth/forgot-password` | Public | `{ email }` | `202` always, whether or not the email exists | `429` | B2 |
| `POST /auth/reset-password` | Public | `{ token, password }` | `204` | `400 TOKEN_INVALID` | B2 |

### User profile

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `GET /users/me` | JWT | none | `200 { id, name, email, settings }` | none | B1 |
| `PATCH /users/me` | JWT | `{ name?, settings? }` | `200 user` | `400` | B1 |
| `PATCH /users/me/password` | JWT | `{ currentPassword, newPassword }` | `204` | `400`, `401 INVALID_CREDENTIALS` | B2 |
| `DELETE /users/me` | JWT | `{ password }` | `204`; removes the user’s data and files | `401` | B2 |
| `GET /users/me/export` | JWT | none | `200` JSON, or ZIP with files | none | B2 |

### Products

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `GET /products` | JWT | Query: `q`, `category`, `status`, `warranty` (`active`, `expiring`, `expired`, `none`), `sort` (`createdAt`, `purchaseDate`, `name`, `warrantyExpiry`; prefix `-` for descending), `page`, `limit` | `200` paged list | `400` bad query | B1 |
| `POST /products` | JWT | Product fields (section 14.2) incl. client `clientId`; `userId`, `verified` rules applied server-side | `201 product` | `400`, `409 DUPLICATE_ID` | B1 |
| `GET /products/:id` | JWT | none | `200 product` | `404` | B1 |
| `PATCH /products/:id` | JWT | Any editable subset | `200 product` | `400`, `404` | B1 |
| `DELETE /products/:id` | JWT | Query `permanent=true` optional | `204`; soft delete, or purge with files | `404` | B1 |
| `POST /sync/import` | JWT | `{ products: [...], documents: [meta...] }` for one-time local upload | `200 { created, skipped, failed: [{id, reason}] }` | `400`, `413` | B1 |

### Documents

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /products/:id/documents` | JWT | `multipart`: `file` (JPEG, PNG, WebP or PDF, max 10 MB), `kind`, optional `id`, `ocrText` | `201 document` metadata | `400 INVALID_FILE`, `404`, `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_TYPE` | B1 |
| `GET /products/:id/documents` | JWT | none | `200 [document]` | `404` | B1 |
| `GET /documents` | JWT | Query `kind`, `q`, `page`, `limit` | `200` paged list | `400` | B2 |
| `GET /documents/:id` | JWT | none | `200 document` metadata | `404` | B1 |
| `GET /documents/:id/file` | JWT | none | `200` file stream; `Cache-Control: private, no-store`; `Content-Disposition` header | `404` | B1 |
| `DELETE /documents/:id` | JWT | none | `204`; file removed from storage | `404` | B1 |

### Invoice processing (optional server OCR)

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /invoices/extract` | JWT | `multipart`: `file`, optional `locale` | `200 InvoiceDraft` (section 12); nothing is saved | `400`, `413`, `415`, `422 NO_TEXT_FOUND`, `429`, `503 OCR_UNAVAILABLE` | B2 |

### Service records and timeline

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `GET /products/:id/service-logs` | JWT | Query `page`, `limit` | `200` paged, newest first | `404` | B2 |
| `POST /products/:id/service-logs` | JWT | Fields from section 14.4 | `201 record`; timeline event created | `400`, `404` | B2 |
| `PATCH /service-logs/:id` | JWT | Editable subset | `200 record` | `400`, `404` | B2 |
| `DELETE /service-logs/:id` | JWT | none | `204` | `404` | B2 |
| `GET /products/:id/timeline` | JWT | Query `from`, `to`, `type` | `200 [event]` by `occurredAt` descending | `404` | B2 |

### Reminders

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `GET /reminders` | JWT | Query `status`, `from`, `to` | `200 [reminder]` | `400` | B2 |
| `POST /reminders` | JWT | `{ productId?, kind, dueAt, leadDays?, channels?, message? }` | `201 reminder` | `400`, `404` | B2 |
| `PATCH /reminders/:id` | JWT | `{ status? , remindAt? }` (dismiss, done, snooze) | `200 reminder` | `400`, `404` | B2 |
| `DELETE /reminders/:id` | JWT | none | `204` | `404` | B2 |
| `POST /internal/reminders/run` | Shared secret header, not a user token | none | `200 { processed, sent }` | `401` | B2 |

### QR passport

| Method and URL | Auth | Request | Response | Errors | Stage |
| --- | --- | --- | --- | --- | --- |
| `POST /products/:id/passport` | JWT | \`{ visibility: 'private' | ‘link’, fields: \[...\], expiresAt? }\` | `201 { url, qrDataUrl, expiresAt }`; creates or rotates the token | `400`, `404` |
| `DELETE /products/:id/passport` | JWT | none | `204`; link stops working immediately | `404` | Later |
| `GET /passport/:token` | Public, rate-limited | none | `200` only the fields the owner chose; no invoices unless explicitly shared | `404` for unknown, revoked or expired tokens | Later |

### Revision 2 API changes

| Change | Endpoint | Notes |
| --- | --- | --- |
| New | `GET /documents/:id/download-url` | Ownership check, then a short-lived signed URL for the private object. Replaces any endpoint that streams file bytes |
| New | `POST /documents/:id/verify-integrity` | Re-reads the stored object, recomputes SHA-256, compares with the recorded hash, appends an audit entry and returns the result. It never claims issuer authenticity |
| Changed | `GET /products` | Adds a `health` filter (green, yellow, red, grey) and an `attention` sort, using the stored `healthSnapshot` |
| Changed | `POST /documents` | Accepts the client SHA-256; the server recomputes it and rejects a mismatch with `422` |
| Removed | `POST /reminders`, `DELETE /reminders/:id` | Reminders are derived from product dates, not created by hand |
| Changed | `PATCH /reminders/:id` | Only snooze or dismiss, recorded in ReminderLogs |
| Renamed | `/service-records` becomes `/service-logs` | Matches the ServiceLogs collection |
| Retained | Passport endpoints | P2; public read returns only allow-listed fields |

Resource identifiers in bodies are `clientId`; ownership is `userId` taken from the token, never from the request.

## 18. Local Storage and Future Synchronization

**Recommended approach: a one-time, user-triggered import of local data into the account, then cloud as the source of truth. Continuous two-way sync is deliberately not built.** It is the simplest approach that loses no data, and it avoids conflict resolution for a product with one person editing on one device at a time.

### Local data model (Dexie)

| Table | Key | Fields beyond the product schema | Indexes |
| --- | --- | --- | --- |
| `products` | `id` (UUID) | `createdAt`, `updatedAt`, `deletedAt`, `syncState` (`local`, `synced`) | `name`, `category`, `purchaseDate`, `warrantyExpiresAt`, `updatedAt` |
| `documents` | `id` (UUID) | `productIds`, `kind`, `mimeType`, `sizeBytes`, `checksum`, `blob`, `thumbnailBlob`, `ocrText` | `productIds` (multi-entry), `checksum` |
| `meta` | `key` | Schema version, backup timestamp | none |

LocalStorage holds only small preferences (`lifto.theme`, `lifto.currency`, `lifto.hints`). Dexie schema versions provide migrations, and the local schema mirrors the cloud schema field for field, so no mapping layer is required.

### Why client-generated UUIDs

A record created offline keeps the same `id` when uploaded. Re-running an import is **idempotent**: the server’s unique `{ userId, clientId }` index turns repeats into `skipped`, never duplicates. Server-assigned IDs would force a remapping step for every reference between documents and products.

### Import flow after login

```mermaid
sequenceDiagram
  participant U as User
  participant FE as React app
  participant L as LocalRepository (Dexie)
  participant S as Express API
  U->>FE: Log in for the first time with local data present
  FE->>U: Offer to upload N products and M documents
  U->>FE: Confirm
  FE->>L: read products (syncState = local)
  FE->>S: POST /sync/import (products + document metadata)
  S-->>FE: created, skipped, failed
  loop each document, in small batches
    FE->>L: read blob
    FE->>S: POST /products/:id/documents (file, id)
    S-->>FE: 201 or error
  end
  FE->>L: mark synced records; keep a backup copy
  FE->>U: Summary with retry for failures
```

Rules that keep it simple and safe:

- Upload is resumable: items already `synced` or answered `skipped` are not sent again.
- Local data is **not deleted** automatically; the user chooses to clear it after a successful summary, and a backup export is offered first.
- After import the app switches to API mode; the local repository may remain as an optional read cache.
- If a user registers on a second device, that device starts from the cloud copy. Merging two diverged local datasets is out of scope.

### If conflicts ever matter (later)

Add `updatedAt` and a per-record `version` counter, send `If-Match`-style versions on updates, and apply last-writer-wins at field level with a visible “edited elsewhere” notice. This needs no change to the identifiers or schema chosen now, which is why it can wait.

### Backup and restore (Stage A)

Export produces one ZIP: `products.json`, `documents.json`, and a `files/` folder named by document ID. Import validates the JSON with the same Zod schemas and uses the same idempotent rules. This protects users against the browser-storage limits in section 8 and doubles as a data-portability feature.

### Revision 2: data changes for local storage

Local records use the same names as the server so import is a straight copy: `clientId` replaces `id`, and `userId` is set at import. New local fields are `sha256`, `healthSnapshot`, `ocrStatus`, `ocrConfidence`, `verified` and the flat date fields. Originals stay as Blobs in their own store, never as Base64 inside product records. A backup export includes the hashes so a restored file can be checked against the recorded value.

## 19. Security Architecture

**Principle: private by default, verify on the server, and never trust the client for ownership, identity or file type.**

| Area | Design |
| --- | --- |
| Password hashing | `bcryptjs`, cost factor 12 (raised over time); unique salt per hash is built in; minimum 10-character passwords; compare with the library’s constant-time function; no password ever logged or returned |
| JWT authentication | Short-lived access token (15 minutes) signed with a strong secret from the environment; payload carries only `sub` (user ID) and expiry; algorithm pinned on verify. Refresh token is random, stored hashed server-side, rotated on use, sent as `httpOnly`, `Secure`, `SameSite` cookie; logout and password change revoke it |
| Token storage in the browser | Access token kept in memory only, not LocalStorage, which limits theft by injected scripts |
| Authorization and ownership | Every query includes `userId` from the verified token. IDs from URLs are never trusted alone. Unauthorized access to another user’s record returns `404`. The `userId` field is stripped from all request bodies |
| Input validation | Zod schema on every body, param and query; unknown keys removed; string lengths capped; query operators from user input are rejected (`$`-prefixed keys) to prevent NoSQL injection; regex search input is escaped |
| File validation | Allow-list of MIME types; magic-byte check against the declared type; extension ignored; generated storage keys; HEIC converted in the browser before upload; PDFs not rendered server-side |
| File size limits | 10 MB per file, 5 files per request, JSON body limit of about 100 KB, total storage per user capped (for example 200 MB on the free plan) |
| Secure file access | Bucket is private. Files are streamed through an authenticated route or issued as signed URLs valid for a few minutes. Responses use `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and a safe `Content-Disposition`. Files are served from a different origin than the app or with a restrictive CSP, so an uploaded file cannot run script in the app |
| API rate limiting | `express-rate-limit`: general limit per IP and per user; strict limits on `/auth/login`, `/auth/register`, `/auth/forgot-password` and `/invoices/extract`; temporary lockout after repeated failed logins |
| Transport and headers | HTTPS only, HSTS, `helmet` defaults, a CSP that allows the app’s own origin and the OCR worker, CORS allow-list of exact origins, no wildcard with credentials |
| CSRF | Access token is sent in a header (not a cookie), so API calls are not CSRF-prone; the refresh endpoint is protected by `SameSite` and an origin check |
| Environment variables | Secrets (`JWT_SECRET`, `MONGODB_URI`, storage keys, SMTP credentials) only in the host’s secret store; `.env` is git-ignored; `.env.example` lists names without values; startup fails fast if any are missing; separate secrets per environment |
| Error handling | Generic messages to clients; internal detail only in logs; no stack traces in production; login errors do not reveal whether an email exists |
| Logging | Request IDs; no passwords, tokens or invoice contents in logs |
| Dependency hygiene | Lockfiles committed, `npm audit` in CI, automated update PRs |
| QR token security | Tokens are at least 128 bits from a cryptographically secure generator, stored as hashes, scoped to one product, revocable and expiring; the public endpoint returns only fields the owner selected (never invoices by default), is rate-limited and returns the same `404` for unknown, revoked and expired tokens |
| Privacy controls | Users can export all their data, delete their account with all files, and see what a passport link exposes. OCR in the browser means invoices are not sent to third parties by default; any cloud OCR option must be opt-in with clear notice. Invoice text is stored only to support search and can be deleted per document |
| Backups | Atlas backups on paid tiers; the free tier does not provide them, so the app’s own export is promoted. Object storage versioning where available |

### Browser-local storage (Stage A)

Local data has **no authentication, no encryption at rest and no isolation between people who share a browser profile**. It is appropriate for a single-user device only. The Settings page states this plainly. Mitigations: HTTPS hosting, a strict CSP so third-party scripts cannot read IndexedDB, no analytics scripts that could read data, and the backup feature. Optional later: an app passcode that encrypts blobs with the Web Crypto API, noting that it protects against casual access only.

### Cloud hardening checklist for the move to Stage B

1. All secrets rotated and stored in the host’s secret manager.
2. MongoDB network access restricted to the API host; a database user with least privilege.
3. Storage bucket private with a dedicated access key limited to one bucket.
4. Rate limits and lockouts enabled and tested.
5. Ownership tests for every route (user A cannot read, change or delete user B’s data).
6. Dependency audit clean and CSP tested in production mode.
7. Privacy page and data-deletion path available before public launch.

### Revision 2: integrity and passport security

- **Signed URLs.** Files are fetched only through short-lived signed URLs issued after an ownership check. The bucket has no public access and responses carry no permanent link.
- **Hash verification.** SHA-256 is recorded at ingestion; the server recomputes it. Re-checks write an append-only audit entry. A local hash can be altered by someone with access to the device, which is why the server copy matters in Stage B.
- **Authenticity wording.** The UI says “File unchanged since upload” or “File differs from the recorded version”. It never says an invoice is authenticated or genuine. Issuer authenticity stays “Not verified” until a supported source (for example a GST e-invoice IRN or QR) is checked.
- **Passport defaults.** A public passport shows only allow-listed fields (for example product name, brand, model and warranty status). It never exposes raw invoices, purchase price, addresses, seller details or signed URLs by default. Tokens are stored as hashes, can expire and can be revoked, and the public route is rate limited.
- **Private invoices** are never public by default.

## 20. Deployment Strategy

**Recommendation: static hosting for the React app (free), Render for the Express API, MongoDB Atlas free cluster for data, an S3-compatible object store for files, and an SMTP provider for email.** Stage A needs only the first item. Free-tier terms change often; the figures below come from third-party summaries and vendor pages found in research and must be confirmed before launch.

| Need | Recommended | Alternatives | Free-tier facts and caveats |
| --- | --- | --- | --- |
| Frontend hosting | Vercel, Netlify or Cloudflare Pages (static React build) | GitHub Pages (works with a router fallback workaround) | One list reports Vercel’s free plan at 100 GB bandwidth ([overview](https://dev.to/_6638a39c349d7e9c85ee20/best-free-tier-platforms-for-developer-projects-2026-the-ultimate-list-4pf8)); static SPAs need a rewrite rule to `index.html` |
| Express backend | Render web service | Railway, Fly.io (credit-based) | Render’s free web services spin down after 15 minutes idle and take about a minute to start again; 750 free instance hours per month ([Render](https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026)). Acceptable for demos, poor for daily use; the paid tier removes the sleep |
| Database | MongoDB Atlas free cluster | Self-host (not advised) | 512 MB storage and about 100 operations per second; no backups on the free tier ([MongoDB](https://www.mongodb.com/cloud/pricing), [limits](https://agentdeals.dev/mongodb-alternatives)); idle free clusters may be deactivated under Atlas terms |
| Document storage | S3-compatible object storage behind `StorageProvider` | Cloudflare R2, Cloudinary, Backblaze B2, AWS S3 | Cloudflare R2 lists a free monthly allowance of 10 GB stored, 1 million Class A and 10 million Class B operations, with no egress fees; confirm current terms before launch. MongoDB GridFS is possible but spends the 512 MB database quota |
| OCR | Tesseract.js in the browser (no hosting) | Cloud OCR for the optional server provider | Section 12 compares options; the server provider is not needed to launch |
| Email | SMTP provider through Nodemailer | Brevo, Resend, Mailgun, Amazon SES | One list reports a 100-emails-per-day free tier for Resend (same overview as above); do not use a personal mailbox for production sending |
| Source control and CI | GitHub with GitHub Actions | GitLab | Run lint, tests and build on every pull request |

### Environments

| Environment | Purpose | Frontend | API | Database and files | Email |
| --- | --- | --- | --- | --- | --- |
| Development | Day-to-day work | Vite dev server | `localhost` Express | Local MongoDB or a dev Atlas database; local-disk storage provider | Console log or a mail catcher |
| Staging | Pre-release checks | Preview deployment per branch or a fixed staging URL | Separate Render service | Separate Atlas database and bucket | Sandbox or a test inbox |
| Production | Real users | Production domain | Production Render service | Production database and bucket, separate credentials | Real SMTP provider |

Configuration is by environment variables only: `VITE_API_BASE_URL`, `VITE_DATA_MODE` (`local` or `api`) on the frontend; `PORT`, `NODE_ENV`, `MONGODB_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CLIENT_ORIGIN`, `STORAGE_*`, `SMTP_*`, `REMINDER_JOB_SECRET` on the backend.

### Release approach

1. Stage A deploys as a static site only; every push to `main` builds and publishes.
2. Stage B is introduced behind `VITE_DATA_MODE`: staging runs `api`, production stays `local` until the API passes the ownership and upload tests.
3. Flip production to `api`, keeping the local import flow available.
4. Health check endpoint `GET /healthz` for the host and an uptime monitor; a keep-alive ping is a workaround for sleeping free hosts, not a fix.

### Cost discipline

Launch at zero cost. The first paid items, in the order they are likely to matter, are an always-on API instance, object storage beyond the free allowance, and database backups. None is needed for the Stage A release.

## 21. One-Day MVP Plan (revised)

**Revision 2 change.** The first release is the core loop plus the P0 completion items. The brief makes the health indicator, hashing, backup and storage warnings P0, so the plan is two focused days: day 1 proves the loop, day 2 completes P0. The estimate is about 12 to 14 working hours in total and is an estimate, not a measurement.

### Day 1: the core loop

| Block | Work | Output |
| --- | --- | --- |
| 1 | Vite app, Tailwind tokens, router, layouts, Dexie schema, repository interfaces | Running shell with local persistence |
| 2 | Add Product: choose file or photo, or enter manually; original saved as a Blob | A product can be created with no OCR |
| 3 | Browser OCR for one image, parsing rules, `InvoiceDraft` | Draft with per-field confidence |
| 4 | Verification screen: editable fields, invoice preview, Save | Verified product with its original invoice |
| 5 | Inventory list and product details with warranty dates | Cards and a details page |

### Day 2: P0 completion

| Block | Work | Output |
| --- | --- | --- |
| 6 | SHA-256 at ingestion on original bytes; hash, size, MIME and timestamp stored | Integrity data on every document |
| 7 | Health module and card badge with four states and reason text | Green, yellow, red and grey cards |
| 8 | Backup export and import; quota and persistence warnings | Data can be recovered; users are warned early |
| 9 | Empty, error and loading states; mobile pass; manual-entry path test; acceptance tests | Release candidate |

### Explicitly out of the first release

Backend, login, MongoDB, service logs, return-window alerts, reminders, hash re-verification screens, QR passport, sharing, email and analytics (P1 and P2).

### MVP acceptance

- [ ] A product can be added with OCR, and without it
- [ ] The verification screen appears for every extraction and nothing is saved before confirmation
- [ ] The original invoice opens unchanged and its SHA-256 is stored
- [ ] Cards show image, name, brand and model, purchase date, warranty status, next service and health state
- [ ] Warranty expiry alone never makes a card red
- [ ] Data survives a reload; a backup can be exported and restored
- [ ] Storage warnings appear near quota
- [ ] No academic or demo wording appears anywhere in the UI, data or docs

### Risks to the plan

Phone photos can be slow to OCR, so manual entry must stay one tap away. If day 2 slips, cut the backup import before cutting hashing or health.

## 22. Long-Term Implementation Roadmap

**Phases 2 to 5 deliver a complete Stage A product; phases 6 to 8 deliver Stage B; phase 9 is open-ended.** Effort figures are estimates for one developer already comfortable with the stack, working full time; double them for part-time or learn-as-you-go work. They are planning ranges, not commitments.

```mermaid
flowchart LR
  P1["1. Architecture approval"] --> P2["2. Frontend foundation + design system"]
  P2 --> P3["3. Inventory + local persistence"]
  P3 --> P4["4. Invoice capture + OCR"]
  P4 --> P5["5. OCR verification + saving"]
  P3 --> P6["6. Backend + MongoDB"]
  P6 --> P7["7. Auth + cloud storage"]
  P5 --> P7
  P7 --> P8["8. Warranty + service tracking"]
  P5 -. "warranty status works locally too" .-> P8
  P8 --> P9["9. Advanced features"]
```

| Phase | Scope | Depends on | Can run independently of | Estimate |
| --- | --- | --- | --- | --- |
| 1. Architecture approval | Review this document, resolve open decisions in section 25, freeze interfaces | None | Everything | 1 to 3 days |
| 2. Frontend foundation and design system | Vite, Tailwind tokens, layouts, UI components, routing, empty and loading patterns | Phase 1 | Data layer and OCR | 2 to 4 days |
| 3. Product inventory and local persistence | Repository interfaces, Dexie, product list, filters, details shell, Settings notice | Phase 2 | OCR work | 3 to 5 days |
| 4. Invoice capture and OCR | Capture UI, preprocessing, pdf.js, Tesseract worker, `OcrProvider`, parser v1 | Phase 2 | Phase 3 (can be built against a stub repository) | 4 to 7 days |
| 5. OCR verification and saving | Review form, confidence marks, line-item picker, save with invoice, failure paths, backup export and import | Phases 3 and 4 | Backend work | 3 to 5 days |
| 6. Backend and MongoDB integration | Express skeleton, config, Mongoose models, products and documents modules, `StorageProvider`, tests | Phase 1 (schemas); needs nothing from the UI | Phases 4 and 5 (a second developer can work in parallel) | 5 to 8 days |
| 7. Authentication and cloud storage | Register, login, refresh, ownership checks, `Api*Repository`, local-data import, deploy staging | Phases 5 and 6 | Warranty features | 5 to 8 days |
| 8. Warranty and service tracking | Warranty tab and expiry list, service records, timeline, dashboard basics, in-app reminders | Phase 7 for cloud; warranty status alone only needs phase 3 | Email features | 5 to 8 days |
| 9. Advanced features and integrations | Email reminders with a scheduler, QR passport, sharing, insurance, resale score, family sharing, analytics, native app | Phase 8 | Each other, mostly | Per feature |

**Independent tracks:** phases 4 and 6 do not depend on each other, so OCR and the backend can proceed in parallel with two people. Warranty status on the product card (computed from existing fields) can ship during phase 5 without waiting for the backend.

**Milestones**

| Milestone | Reached when |
| --- | --- |
| M1: Local MVP | Phases 2 to 5 complete; section 21 checks pass |
| M2: Cloud beta | Phase 7 complete; ownership tests pass; staging deployed |
| M3: Lifecycle release | Phase 8 complete; timeline and warranty tracking in use |
| M4: Sharing release | QR passport with security review done |

**Rule for scope changes:** any new feature must name the P-tier it belongs to, and nothing from P1 or P2 enters a phase before M1.

### Revision 2: phase adjustments

Because the P0 and P1 split changed, phase 1 now ends with the health indicator, SHA-256 recording, backup export and storage warnings. Backend, auth, service logs, return-window tracking, reminders, integrity verification and the timeline move to the P1 phase. The QR passport, sharing, issuer verification, email notifications, analytics, insurance exports and resale readiness stay in P2. Backend OCR is added at the start of P1 behind the provider adapter.

## 23. Technical Risks

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R1 | Browser OCR is inaccurate on real phone photos and varied invoice layouts | High | High | Review form is mandatory; preprocessing tuned on real samples; confidence marks; manual entry always available; measure correction rates; optional server provider behind the same interface |
| R2 | Parser rules fail on unusual formats and languages | High | Medium | Start with a small set of fields; build a test set of real sample invoices (with personal data removed) and run it in CI; grow the brand and category dictionaries from user corrections |
| R3 | Data loss in browser storage (cleared data, eviction, private mode) | Medium | High | Request persistent storage; warn in the UI; backup export from the first release; push users toward Stage B |
| R4 | Mobile browser differences (camera input behaviour, large images, memory limits, HEIC) | Medium | Medium | Test on real iOS and Android devices; downscale before OCR; convert HEIC in the browser; the capture hint is ignored on desktop and can remove the gallery option on Android, so offer both buttons ([web.dev](https://web.dev/media-capturing-images/?hl=nl)) |
| R5 | OCR is slow on low-end phones | Medium | Medium | Web Worker, progress indicator, image size cap, cache of language data, cancel button |
| R6 | Tesseract.js cannot read PDFs directly | Certain | Low | pdf.js renders pages first; limit pages processed ([Tesseract.js docs](https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/docs/faq.md)) |
| R7 | Free hosting sleeps or has limits (API cold starts about a minute on Render free, 512 MB database, no free backups) | High | Medium | Keep Stage A usable without the API; label free-tier limits in staging; budget for an always-on instance before real users; export tools for users |
| R8 | Migration from local to cloud loses or duplicates records | Medium | High | Client-generated IDs, idempotent import, no automatic local deletion, backup before import, test with large and partial datasets |
| R9 | Files stored in the database exhaust the free quota | Medium | Medium | Files only in object storage; MongoDB holds metadata |
| R10 | Private invoices exposed by a misconfigured bucket or missing ownership check | Low | Very high | Private bucket, authenticated streaming, ownership test for every route, security review before launch |
| R11 | Scope creep into P1 and P2 features before the core loop is solid | High | High | The roadmap gate (M1) and the P-tier rule in section 22 |
| R12 | Third-party pricing and free-tier terms change | Medium | Medium | Provider interfaces for storage, OCR and mail; confirm terms at decision time |
| R13 | Competitor details in this document could not be fully verified | Known | Low | Hands-on review of the live products before design sign-off (section 3) |
| R14 | Accidental inclusion of non-product identity (names, labels, seed data) in code or docs | Low | Medium | Pre-merge check: a repository search for disallowed terms and a review of seed data and metadata |

### Revision 2 risks (R15 to R21)

| ID | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| R15 | A hash record is mistaken for proof the invoice is genuine | Users or third parties over-trust a file | Fixed wording in the UI; authenticity shown separately and defaulted to not verified |
| R16 | A locally stored hash is altered along with the file | Integrity check passes on a tampered file | Disclose the limit; server-side hash copy in Stage B |
| R17 | OCR or PDF handling is slow or fails on mobile | Users abandon adding a product | Manual entry is always one tap away; no raster OCR on mobile; cancellable progress |
| R18 | Free-tier terms for R2, Atlas or OCR change | Unexpected cost or limits | Confirm current pricing before launch; storage and OCR sit behind adapters |
| R19 | A health rule misclassifies a product | Wrong red or green state | Reasons shown in text, configurable thresholds, rules unit-tested, expiry alone never red |
| R20 | A passport view leaks private data | Privacy breach | Allow-list of fields, private by default, revocation, tests for each field |
| R21 | Browser storage is evicted or the quota is reached | Local invoices lost | Persistence request, quota warnings, backup export prompts |

## 24. Final Architectural Recommendations

**Build the local-first Stage A, keep every storage and OCR call behind an interface, and add the backend only after the invoice loop works on a real phone.** Seven recommendations follow, then the decision records.

1. **Protect the core loop.** Capture, OCR, review, save and reopen with the invoice are the product. Nothing else is scheduled before milestone M1.
2. **Treat the repository interfaces as the most important code in the project.** They are what make Stage B an addition rather than a rewrite. Review them with the same care as the database schema.
3. **Generate IDs on the client from the first commit.** It costs nothing now and removes the hardest part of a later migration.
4. **Assume OCR is wrong some of the time.** Design the review screen, confidence marks and manual fallback first; tune accuracy second.
5. **Be honest about local storage.** State its limits in the product, ship backup export early, and do not describe Stage A as secure multi-user storage.
6. **Keep files out of MongoDB.** Metadata in the database, bytes in private object storage.
7. **Collect real sample invoices early** (with personal data removed). They drive parser quality, the test set and the decision on whether paid OCR is justified.

### Technical decision records

| ID | Decision | Status | Alternatives considered | Consequence |
| --- | --- | --- | --- | --- |
| ADR-1 | Local-first Stage A with IndexedDB, then API | Proposed | Backend-first; LocalStorage only | Usable immediately and free; needs an import path and honest limits |
| ADR-2 | Repository interfaces with `Local*` and `Api*` implementations | Proposed | Calling Dexie or Axios from components | Slightly more files; no UI rewrite at Stage B |
| ADR-3 | Client-generated UUID as the public record `id`, with a unique `{ userId, clientId }` index | Proposed | Server-assigned ObjectId only | Idempotent import; client must be trusted only for uniqueness, never ownership |
| ADR-4 | Tesseract.js in the browser as the default OCR, behind `OcrProvider` | Proposed | Cloud invoice processors; server-side Tesseract | Free and private; lower accuracy, so the review form is mandatory |
| ADR-5 | Rule-based invoice parser with confidence per field | Proposed | A paid structured-extraction API from day one | No cost or vendor lock-in; more parser work and a growing test set |
| ADR-6 | Files in object storage, metadata in MongoDB | Proposed | GridFS; base64 inside documents | Protects the 512 MB database; one more service to configure |
| ADR-7 | Short-lived access JWT in memory plus rotating refresh token in an `httpOnly` cookie | Proposed | Long-lived JWT in LocalStorage; server sessions | Better protection from script theft; slightly more auth code |
| ADR-8 | Modular monolith (feature modules, one deployable) | Proposed | Microservices; serverless functions | Simple to run; modules can be split later if justified |
| ADR-9 | One-time user-triggered import instead of continuous sync | Proposed | Two-way sync with conflict resolution | Simple and lossless for single-user use; no multi-device offline editing yet |
| ADR-10 | TanStack Query plus Context instead of a global store | Proposed | Redux Toolkit | Less boilerplate; async data caching works for both stages |
| ADR-11 | Zod schemas shared by the frontend and backend | Proposed | Mongoose-only validation; Joi | One definition of valid data; needs a shared package or copied file |
| ADR-12 | Timeline events stored as a derived collection | Proposed | Compute the timeline on every read | Fast ordered reads; events must be regenerated if rules change |

### Open decisions for the team

- TypeScript or JavaScript for the codebase (recommended: TypeScript on the shared data types, but not required).
- Which object-storage provider to use, after checking current free-tier terms.
- Whether a cloud OCR option belongs in the first cloud release or waits for accuracy data.

### Revision 2 decisions (ADR-13 to ADR-18)

| ADR | Decision | Reason |
| --- | --- | --- |
| ADR-13 | Integrity model with three separate concepts: file integrity (SHA-256 of the original bytes), user-confirmed information, and issuer authenticity (default not verified) | A hash detects change against the recorded value; it does not show a retailer issued the invoice |
| ADR-14 | Health indicator is a pure, configurable rules engine shared by frontend and backend, with four dimensions and a worst-of attention result | Consistent cards, filters and counts; rules can grow without rewrites |
| ADR-15 | Stage A reads PDF text layers only and runs OCR only on single images; manual entry always works | Keeps mobile fast and never blocks product creation |
| ADR-16 | Cloudflare R2 (or any S3-compatible store) with a private bucket and short-lived signed URLs | No egress fees, no public files, replaceable behind `StorageProvider` |
| ADR-17 | Reminders are derived from product dates; ReminderLogs record shown, sent, snoozed and dismissed | No duplicate source of truth; a unique index keeps email sending idempotent |
| ADR-18 | Original document, extraction snapshot and verified product data are stored separately; seven collections only | Editing a product never changes the original or the audit trail |

The open decision on object storage is resolved: Cloudflare R2 is the default, subject to confirming current terms before launch.

## 25. Architecture Approval Checklist

Tick each item once it is reviewed and agreed. Nothing here is started until the list is complete.

**Product and scope**

- [ ] The core loop (invoice to product to invoice retrieval) is confirmed as the only P0 outcome
- [ ] P0, P1 and P2 classification and implementation order are accepted (section 6)
- [ ] Stage A as the first release, Stage B as the production target (sections 8 and 9)
- [ ] The one-day MVP scope and its exclusions are accepted (section 21)

**Architecture**

- [ ] Modular monolith confirmed; no microservices
- [ ] Repository interfaces and error model reviewed (section 8)
- [ ] Client-generated IDs and the one-time import approach accepted (section 18)
- [ ] MongoDB schemas, indexes and relationships reviewed (section 14)
- [ ] REST API groups B1 and B2 reviewed (section 17)

**OCR**

- [ ] Browser OCR as the default, with the `OcrProvider` interface (section 12)
- [ ] Review-before-save rule and failure behaviour confirmed
- [ ] A set of real sample invoices will be collected for testing

**Design**

- [ ] Design direction, tokens and avoid-list approved (section 4)
- [ ] Live competitor products reviewed hands-on (section 3 notes the gaps)

**Security and privacy**

- [ ] Security design accepted, including the stated limits of local storage (section 19)
- [ ] Privacy defaults accepted: private files, opt-in sharing, data export and deletion

**Delivery**

- [ ] Free-tier hosting plan accepted and terms re-checked before launch (section 20)
- [ ] Roadmap, estimates and milestones M1 to M4 accepted (section 22)
- [ ] Open decisions in section 24 resolved (TypeScript, object storage provider, cloud OCR timing)
- [ ] Identity check passed: no non-product references in code, docs, metadata or seed data

### Sources

Pages opened or found in search and used in this document, as of 2026-12-20.

- [Itemtopia, App Store listing](https://apps.apple.com/app/id952405279), [Itemtopia media assets page](https://www.itemtopia.com/media-assets), [Itemtopia site](https://www.itemtopia.com/home-3), [Itemtopia Lite listing](https://mwm.ai/apps/itemtopia-lite/6756947664)
- [iMaintain: AI Maintenance CMMS, App Store listing](https://apps.apple.com/app/6748581405)
- [Sortly, App Store listing](https://apps.apple.com/app/id529353551), [Sortly pricing on Capterra](https://www.capterra.com/p/169199/Sortly-Pro/pricing/)
- [Warranty Receipt Tracker, App Store listing](https://apps.apple.com/app/id6739620977)
- [Tesseract.js README](https://raw.githubusercontent.com/naptha/tesseract.js/master/README.md), [Tesseract.js FAQ](https://de.github.com/naptha/tesseract.js/blob/master/docs/faq.md), [browser OCR overview](https://dev.to/helloashish99/ocr-in-the-browser-how-tesseractjs-makes-pdf-text-extraction-free-5ab2)
- [OCR API comparison 2026](https://resources.rework.com/tools/ai-data-infra/best-ocr-apis-2026), [OCR API ranking](https://andrew.ooo/answers/best-ocr-document-extraction-apis-2026-ranked/), [free OCR tools](https://www.edenai.co/es/post/top-free-ocr-tools-apis-and-open-source-models)
- [web.dev: capturing an image from the user](https://web.dev/media-capturing-images/?hl=nl)
- [MongoDB Atlas pricing](https://www.mongodb.com/cloud/pricing), [free-tier summary](https://agentdeals.dev/mongodb-alternatives)
- [Render free-tier article](https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026), [free-tier platform list](https://dev.to/_6638a39c349d7e9c85ee20/best-free-tier-platforms-for-developer-projects-2026-the-ultimate-list-4pf8)

### Revision 2 checklist additions

- [ ] The health indicator rules, thresholds and four states are approved
- [ ] The integrity wording (file unchanged versus issuer authenticity) is approved
- [ ] Stage A PDF and OCR policy is approved
- [ ] R2 with signed URLs is approved as the file store
- [ ] The seven-collection model is approved
- [ ] Section 26 acceptance tests are approved

### Revision 2 sources

- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing
- AWS Textract pricing page and Azure AI Document Intelligence pricing page: current prices to be confirmed before choosing a provider
- GST e-invoice system (IRN and signed QR): the GSTN e-invoice portal and its QR verifier
- Indie Hackers post about VaultlyKeep (partial confirmation of that product); Itemtopia and Sortly public pages and store listings. IMaintain and Scanlily could not be reconciled and are marked as such in section 3

## 26. LIFTO Product Vision and Implementation Acceptance Criteria

This section states what LIFTO is, in one continuous product from the first release to production, and the tests that decide whether a build matches it. It adds no code.

### 26.1 Core user journey

**Purchase, Scan invoice, Extract information, Verify, Save, Track, Protect.**

| Step | What happens | Rule |
| --- | --- | --- |
| Purchase | The user buys a product and keeps the invoice | LIFTO starts from the invoice they already have |
| Scan invoice | Camera, photo or file (image or PDF); the original is stored untouched | Manual entry is always offered beside it |
| Extract | Optional OCR returns a draft: product name, brand, model, serial number, purchase date, price, seller, invoice number, warranty duration and dates, return deadline, tax information, and several products where practical | A draft is never trusted and never saved on its own |
| Verify | An editable screen shows each field with its confidence beside the invoice | Mandatory; the user confirms before anything is saved |
| Save | Product, original invoice and SHA-256 are stored; dates are calculated | The original is kept independently of extracted data |
| Track | Warranty, return window, service and health status appear on the card | Return windows and service logs arrive in P1 |
| Protect | Integrity recorded and re-checkable, backups, and later a private-by-default passport | No claim of official authentication |

### 26.2 Product card design

Each card shows: product image, name, brand and model, purchase date, warranty status, next service and a health indicator. Cards stay uncluttered; detail lives on the product page. The health indicator uses a subtle coloured border, a dot, a badge and a line of explanatory text, so state never depends on colour alone. A missing image shows a neutral placeholder.

### 26.3 Health indicator rules

| State | Meaning | Example reasons |
| --- | --- | --- |
| Green, Healthy | Nothing needs attention | Warranty active, no service due, original file unchanged |
| Yellow, Attention | Something is coming up or incomplete | Warranty ends within the threshold, service due soon, return window closing, details not yet confirmed |
| Red, Action required | The user should act now | Service overdue, return deadline within the alert window, stored file differs from its recorded hash |
| Grey, Unknown or Pending | Not enough information | Extraction awaiting verification, no warranty dates, no document |

**Four dimensions** are evaluated separately: warranty status, service status, document integrity status and overall attention status. Overall attention is the most serious dimension result, capped as follows: missing data gives grey, not green.

**Rules**

1. **Warranty expiry alone never makes a product red.** An expired warranty is shown as Expired in the warranty line and does not change overall attention by itself.
2. Thresholds are configurable defaults: warranty expiring in 30 days, return alert in 7 days, service due soon in 14 days. Users can override them in Settings.
3. Rules are pure functions with a common interface (input: product, primary document, settings; output: state, reason code, readable reason). New rules can be added without changing the card.
4. Every state shows its reason in words.
5. A denormalised `healthSnapshot` supports server-side filtering and can always be recomputed.

### 26.4 Invoice integrity model

Three things are kept distinct:

| Concept | What it means | Source |
| --- | --- | --- |
| File integrity | The stored file matches the hash recorded at ingestion | SHA-256 of the original bytes |
| User-confirmed information | The user checked the extracted fields | The verification screen |
| Issuer authenticity | The retailer actually issued the invoice | Not verified by default |

A SHA-256 hash detects changes relative to the recorded hash. It does not independently establish that an invoice was genuinely issued by a retailer. LIFTO therefore never describes an invoice as officially authenticated. In future, where a supported source exists (for example a GST e-invoice carrying an IRN and signed QR code), LIFTO can check the invoice against that source and show the result as a separate, labelled status.

The original is immutable. Replacing it creates a new document that supersedes the old one. Hash, size, MIME type and upload time are stored with an append-only audit history of checks and actions.

### 26.5 Initial release scope

Included (P0): inventory, invoice capture, optional OCR, verification screen, product creation, original invoice preservation, product details, warranty information, IndexedDB persistence and the health indicator, plus SHA-256 at ingestion, backup export and storage warnings. Excluded: backend, login, reminders, service logs, return-window alerts, passport, sharing, email and analytics.

### 26.6 Production evolution strategy

| Phase | Adds | Does not change |
| --- | --- | --- |
| P0 first release | Frontend-only app on IndexedDB | Repository interfaces, field names |
| P1 | Express and MongoDB, auth, R2 file storage, backend OCR adapter, service logs, return-window tracking, reminders, integrity verification, timeline | The React app, switched by `VITE_DATA_MODE`; one user-triggered import using `{ userId, clientId }` |
| P2 | QR passport with allow-listed public fields, sharing, issuer verification, email notifications, analytics, insurance exports, resale readiness | Private-by-default documents |

The architecture stays a modular monolith, with no Next.js, Firebase, Supabase, PostgreSQL or Python backend.

### 26.7 Acceptance tests

| ID | Test | Expected result |
| --- | --- | --- |
| AT-01 | Add a product with no OCR, manual entry only | Product saved after verification |
| AT-02 | Add an image invoice with OCR | Draft appears on the verification screen; nothing saved before confirm |
| AT-03 | OCR fails or is cancelled | User lands on the same editable form; no error blocks saving |
| AT-04 | Add a PDF invoice | Stored, previewed and hashed; text layer read when present; no raster OCR on mobile |
| AT-05 | Open the saved invoice | The original opens unchanged; the stored hash equals SHA-256 of the file |
| AT-06 | Edit a product field after saving | Original document and hash unchanged; extraction snapshot unchanged |
| AT-07 | Product with warranty ended and no other issue | Warranty line says Expired; card is not red |
| AT-08 | Product with service overdue | Red state with reason in text |
| AT-09 | Product with unconfirmed extraction | Grey Pending state |
| AT-10 | Health states viewed without colour | State is clear from icon, label and text |
| AT-11 | Reload and reopen the app | Products and invoices persist |
| AT-12 | Export a backup, clear data, restore | Products, files and hashes restored and match |
| AT-13 | Fill storage near quota | A warning shows; existing data intact |
| AT-14 | Search UI, data and docs for academic or demo wording | None found |
| AT-15 | (P1) Upload an invoice with a wrong client hash | Server rejects with a hash mismatch |
| AT-16 | (P1) Download a document | Short-lived signed URL; no permanent link |
| AT-17 | (P1) Another user requests a product or file | Response is 404 |
| AT-18 | (P1) Modify a stored file and run an integrity check | Status shows a mismatch and an audit entry; wording does not claim authenticity |
| AT-19 | (P2) Open a public passport | Only allow-listed fields; no invoice, price, address or private data |
| AT-20 | (P1) Reminder job runs twice for one due date | One reminder only |

### 26.8 Retained, changed, new, deferred and outstanding

| Group | Items |
| --- | --- |
| Retained | Stack, modular monolith, two stages, repository interfaces, Dexie, JWT with refresh cookie, review-before-save OCR |
| Changed | `ownerId` and `id` became `userId` and `clientId`; seven collections; PDF policy in Stage A; R2 with signed URLs; service records renamed service logs; reminders derived; priorities re-split; MVP now two days |
| New | Health indicator, integrity model, verification screen requirements, passport schema, acceptance tests |
| Deferred | Passport, sharing, issuer verification, email, analytics, insurance exports, resale readiness |
| Outstanding risks | R15 to R21 in section 23; unreconciled research items (IMaintain, Scanlily); OCR provider choice pending a test on real invoices; vendor prices to confirm |

### 26.9 Validation against the review questions

Every section was rechecked for: one continuous product rather than a demo, the invoice-first journey, mandatory verification, original preservation, honest integrity wording, uncluttered cards, a non-colour-only health indicator, manual entry that always works, private-by-default files and passports, and no academic or demo identity. Sections changed in this revision are marked “Revision 2”; sections not marked were rechecked and kept.
