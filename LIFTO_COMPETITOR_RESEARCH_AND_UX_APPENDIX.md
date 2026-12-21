# LIFTO — Competitor Research & UX Intelligence Appendix (V1.0)

**Research Date:** 2026-12-21  
**Authoritative Spec:** [LIFTO_FINAL_ARCHITECTURE_V1.md](file:///Users/jai/PROJECTS/LIFTO/LIFTO_FINAL_ARCHITECTURE_V1.md)  
**Scope:** Independent market verification of 12 household, personal asset, home maintenance, and digital passport competitors, customer feedback analysis, verification-status classification, and original LIFTO product responses.

---

## 1. Research Methodology, Verification Taxonomy & Limitations

Every competitor claim below is tagged by evidentiary status. No feature, screenshot, screen flow, or price was fabricated. Authenticated dashboards behind paywalls or sign-up gates were **not** inspected unless public demos/documentation existed, and those gaps are explicitly marked.

| Verification Status | Meaning |
| --- | --- |
| **Verified in official docs / listing** | Confirmed directly on vendor pricing pages, help documentation, terms/privacy policies, or official App Store / Google Play listings |
| **Marketing claim only** | Stated on vendor landing pages without independent operational verification or technical documentation |
| **Reported by user review** | Observed in independent customer reviews (App Store, Google Play, Capterra, G2, Reddit) |
| **Not verified** | Could not be inspected directly (e.g., authenticated app screens or unfound product pages) |
| **Not available / Discontinued** | Feature absent or consumer product shut down |

**Note on prior input files:** The December 20, 2026 report (*"LIFTO — Deep Web Research, Competitor Analysis & Architecture Verification Report"*) referenced in the Revision 2 prompt was **not present in the workspace**; only its integrated summary in Revision 2 Section 3 was available. All competitor data in this appendix was independently re-verified via live web searches on 2026-12-21. Importantly, **iMaintain.ai** was re-verified and correctly attributed to the AI-powered consumer home/property asset platform (`imaintain.ai`), correcting Revision 2’s misattribution to an unrelated industrial CMMS app.

---

## 2. Competitor Profiles & Pricing Restrictions

### 2.1 Itemtopia (`itemtopia.com`)
- **Positioning & Audience:** Personal home inventory, collections, and small-workspace asset tracker with multi-user sharing and estate/insurance exports.
- **Platforms:** iOS, Android, Web (`app.itemtopia.com`), offline access supported on mobile. *(Verified in official listing)*
- **Pricing & Limits:**
  - **Free Tier:** Capped at **20 items**; includes photo attachments, receipts, warranties, barcode scanning, offline access, and basic AI assistance. *(Verified in official listing / SoftwareAdvice / Capterra)*
  - **Premium:** **\$7.99–\$8.00/month** (or ~\$79.99/year); unlocks unlimited items, **2 GB** attachment storage, custom categories/fields, multi-user access, and PDF/CSV insurance/estate reports. *(Verified in official listing)*
  - **Itemtopia Lite:** Separate local-only, no-account iOS variant. *(Verified in App Store listing)*
- **Strengths:** Item-as-hub layout (notes, receipts, warranties, reminders, QR label per item); 30-day warranty expiry alerts; local-only Lite option.
- **Weaknesses / Gaps:** Low 20-item free cap forces immediate paywall friction; lacks purchase-transaction grouping and invoice-integrity hashing.

### 2.2 Sortly (`sortly.com`)
- **Positioning & Audience:** Mobile-first visual inventory software focused primarily on small businesses, stockrooms, and field equipment.
- **Platforms:** iOS, Android, Web (`app.sortly.com`).
- **Pricing & Limits (2026):**
  - **Free:** 1 user, **100 unique items**, up to 8 photos/item, QR generation/scanning. *(Verified in listing / Shelf comparison)*
  - **Advanced:** ~\$49/month (~\$24/mo annual promo), 500 unique items, 2 users, check-in/out, low-stock alerts.
  - **Ultra:** ~\$149/month (~\$74/mo annual promo), 2,000 items, 5 users, purchase orders, pick lists.
  - **Premium / Pro:** ~\$299/month (~\$149/mo annual promo), 5,000 items, 8 users, custom roles, QuickBooks Online.
- **Strengths:** Clean visual folder/tag hierarchy (`Property -> Room -> Bin`), strong barcode/QR scanning, up to 8 photos per item.
- **Weaknesses / Gaps:** Expensive business pricing; lacks consumer warranty tracking, return windows, repair costs, and invoice-first workflows.

### 2.3 iMaintain.ai (`imaintain.ai`) — *Corrected Attribution*
- **Positioning & Audience:** Consumer-first AI home inventory, property/room, vehicle, pet, and maintenance platform (`imaintain.ai`). **Distinct from industrial CMMS apps sharing the "iMaintain" name.**
- **Platforms:** Web-first responsive SaaS + mobile access. *(Verified in official docs)*
- **Pricing & Limits:**
  - **Free Trial:** 14-day trial on Essential (no credit card required); **no permanent free tier**. *(Verified on `imaintain.ai`)*
  - **Essential:** ~\$9/month (individuals, 300 AI credits/mo ≈ 150 Copilot requests).
  - **Plus / Business:** Multi-user household/small-business collaboration, 600+ AI credits/mo, role permissions, add-on packs (extra properties/storage/250 AI credits).
- **Strengths:** Properties & rooms (`HVAC`, appliances, belongings, vehicles), AI photo-to-item & receipt extraction, natural-language AI Copilot chat, shared household task calendar with member acceptance, role permissions, human-readable **ZIP export**, explicit non-training AI privacy promise.
- **Weaknesses / Gaps:** No permanent free or offline local-first tier; relies on gated AI credit packs; no immutable SHA-256 ingestion integrity model.

### 2.4 HomeZada (`homezada.com`)
- **Positioning & Audience:** Comprehensive "digital home binder" for homeowners (inventory, maintenance, remodels, home equity/finances).
- **Platforms:** Web, iOS, Android.
- **Pricing & Limits:**
  - **Essentials (Free):** Basic inventory, digital document storage, home contacts. *(Verified on `homezada.com`)*
  - **Premium (~\$59–\$79/year):** Unlocks maintenance schedules, remodel budgets, home finance dashboards, AI homeowner chat, PDF/Excel reports.
  - **Deluxe (~\$149/year):** Up to **3 properties** (primary, vacation, rental).
- **Strengths:** Pre-populated room/space templates cutting onboarding effort; seasonal maintenance checklists; insurance-ready Household Inventory PDF.
- **Weaknesses / Gaps:** Aggressive upgrade paywalls on login; strict no-refund annual billing and difficult mobile cancellation reported in user reviews; cluttered with mortgage/remodel accounting.

### 2.5 Nest Egg / Nest Egg Lite / Nest Egg Cloud (`nestegg.cloud`)
- **Positioning & Audience:** Barcode-driven personal home inventory (Lite/Standard) and separate cloud-synced team inventory (Cloud).
- **Platforms:** iOS (Lite & Standard), iOS/Android/Web (Cloud).
- **Pricing & Limits:**
  - **Nest Egg Lite:** Free, capped at **25 items**, single device. *(Verified in App Store listing)*
  - **Nest Egg Home Inventory (Standard):** One-time purchase (no subscription), unlimited local items, iCloud backup, QR labels, attachments, CSV/HTML export.
  - **Nest Egg Cloud:** Subscription for multi-user cross-platform sync.
- **Strengths:** Fast UPC barcode lookup + online replacement price lookup; lending/borrowing tracker; beloved one-time-purchase local option.
- **Weaknesses / Gaps:** Split product line confuses users migrating from local/Lite to Cloud; click-heavy photo entry; weak PDF/invoice OCR and household maintenance planning.

### 2.6 Scanlily (`scanlily.com`)
- **Positioning & Audience:** AI photo/video cataloging + physical QR-sticker asset tracker for homes, storage, and small teams.
- **Platforms:** iOS, Android, Web spreadsheet dashboard (offline photo capture queues for sync).
- **Pricing & Limits:**
  - **Free:** 1 user, **500 base items** (unlimited if tagged with purchased Scanlily QR stickers), 20 AI video recognitions, CSV export. *(Verified on `scanlily.com`)*
  - **Pro (\$9/mo or \$90/yr):** 2 users, unlimited AI video recognition, AI comparable valuation, custom fields, location hierarchy, GPS map.
  - **Ultra (\$35/mo) / Premium (\$75/mo):** 5+ users, booking/lending, role permissions, POs/invoices, API.
- **Strengths:** Video walkthrough AI cataloging; "appless" QR links scanned via native camera without installing an app; generous 500-item free base; offline capture.
- **Weaknesses / Gaps:** Physical QR-sticker focus feels tedious for everyday appliances; weak invoice/warranty/service lifecycle depth.

### 2.7 Dib (`dib.io`)
- **Positioning & Audience:** AI-powered home & vehicle management assistant (positioned as a modern Centriq/Encircle replacement).
- **Platforms:** iOS, Android, Web.
- **Pricing & Limits:**
  - **Free Tier:** Core inventory, receipt/manual vault, Centriq migration support. *(Verified on `dib.io`)*
  - **Dib Pro:** ~\$149.99/year (promos ~\$10/mo or \$120/yr), full AI smart add, government recall lookup, multi-property management, AR Design Studio.
- **Strengths:** Multi-property switching, vehicle service tracking, automated manual lookup, **government product recall checking**, document AI extraction.
- **Weaknesses / Gaps:** High ~\$150/yr list price; AI auto-extracted valuations/details require frequent manual correction.

### 2.8 VaultlyKeep (`vaultlykeep.com`)
- **Positioning & Audience:** Browser-centric receipt, warranty, and return-window tracker.
- **Platforms:** Web / PWA.
- **Pricing & Limits:** Freemium; **Free** basic receipt vault + **Pro** (listed from \$9.99/mo on launch listings) adding push notifications, household sharing, PDF insurance exports, spending insights, and resale provenance. *(Verified in product listings / Indie Hackers)*
- **Strengths:** Dedicated **return-window countdowns** alongside warranty expiry; smart receipt autofill; web-first simplicity.
- **Weaknesses / Gaps:** Narrow receipt focus; lacks properties/rooms, maintenance plans, and full repair history.

### 2.9 Your Product Passport (`yourproductpassport.com`)
- **Positioning & Audience:** Consumer mobile wallet for warranties, return policies, brand support contacts, and resale transfers.
- **Platforms:** iOS, Android. *(Free consumer app; minimal public review history as of 2026-12-21)*
- **Strengths:** Clear product-passport framing (ownership proof + support links + transfer readiness).
- **Weaknesses / Gaps:** Lacks web desktop management, multi-property household hierarchies, OCR invoice line-item splitting, and maintenance scheduling.

### 2.10 Homer (`homer.co`) & the Centriq Shutdown Story
- **Centriq Shutdown Lesson:** Centriq was a beloved home appliance/manual tracker that **shut down all operations**, forcing users to scramble for CSV exports before deletion. *(Verified via AlternativeTo / Dib / Reddit)*
- **Encircle Consumer Shutdown Lesson:** Encircle similarly **discontinued its free consumer home inventory app**, stranding homeowners and triggering backlash over sudden data-access cutoffs. *(Verified via Reddit / Scanlily)*
- **Homer Response:** `homer.co` (Apple *App of the Day*, 4.3+ rating) launched a direct **Centriq CSV Importer**, offering a free core tier with photo inventory, automatic owner's manual finder, AI manual-chat bot, floor-plan scanner, paint-code logs, and home timeline/expenses.
- **Critical Architectural Lesson for LIFTO:** Users deeply fear SaaS lock-in and sudden app shutdowns (Centriq, Encircle). LIFTO’s **Stage A local-first ownership + versioned open ZIP backup export** directly neutralises existential platform-shutdown risk.

### 2.11 UnderMyRoof (`binaryformations.com`)
- **Positioning & Audience:** Mature consumer home inventory, warranty, maintenance, and insurance claim manager (successor to *Home Inventory*).
- **Platforms:** iOS & macOS only (~4.7/5 App Store rating).
- **Strengths:** Polished insurance claim manager, parts/maintenance logs, receipt storage.
- **Weaknesses / Gaps:** Apple-only ecosystem lock-in; subscription push frustrates one-time buyers; UI can feel dense.

---

## 3. Unified Competitor Feature Matrix

Legend: **Verified Docs** = Confirmed in official docs/listings · **Marketing** = Landing page claim · **User Review** = Reported in reviews · **Not Verified** = Uninspected · **N/A** = Absent.

| Capability | Itemtopia | Sortly | iMaintain.ai | HomeZada | Nest Egg | Scanlily | Dib | VaultlyKeep | YPP | Homer | UnderMyRoof | **LIFTO V1.0 Target** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Web + Mobile Responsive / PWA** | Verified Docs (Web+Mob) | Verified Docs (Web+Mob) | Verified Docs (Web-first) | Verified Docs (Web+Mob) | Cloud only (Std Apple) | Verified Docs (Web+Mob) | Verified Docs (Web+Mob) | Verified Docs (Web/PWA) | Mobile only | Mobile-first | Apple only | **Web-first SPA + PWA** |
| **No-Account Local Tier** | Lite app only | N/A | N/A (14d trial) | N/A | Standard app | N/A | N/A | N/A | N/A | N/A | Local/iCloud | **Stage A (free forever)** |
| **Free Tier Item Cap** | 20 items | 100 items | None (trial) | Basic free | 25 (Lite) | 500 base | Free core | Free basic | Free | Free core | Limited free | **Unlimited local; generous cloud** |
| **Multi-Property & Rooms** | Folders | Folders | Verified Docs | Deluxe (3 homes) | Rooms | Hierarchy | Verified Docs | N/A | N/A | Home spaces | Rooms | **Core Household -> Property -> Location** |
| **Household Roles & Private Items** | Paid | Paid (teams) | Verified Docs (Plus) | Shared | Cloud paid | Paid (Ultra) | Not Verified | Pro sharing | N/A | Shared | Apple sharing | **Owner/Admin/Editor/Viewer + private assets** |
| **Invoice OCR & Multi-Item Split** | Receipts | N/A | AI receipt scan | Receipts | Barcode only | Premium POs | AI extract | Smart autofill | Receipts | Receipt scan | Receipts | **OCR + PDF text + line-item split -> Purchase/Asset** |
| **Immutable File + SHA-256 Audit** | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | **Core differentiator (3-part trust)** |
| **Warranty + Return Window** | Warranty (30d) | Alerts | Warranty | Warranty | Warranty | N/A | Warranty | Warranty + Return | Both | Warranty | Warranty | **Multi-coverage + return deadlines** |
| **Maintenance Plans & Service Costs** | Linked services | N/A | Verified Docs | Premium | N/A | Booking only | Verified Docs | N/A | N/A | Tasks + expenses | Logs | **Recurring/one-time plans + ServiceLogs + costs** |
| **AI Copilot Grounded in Records** | AI assist | N/A | Verified Docs | Premium AI | N/A | "Ask AI" | Smart Add | N/A | N/A | Manual AI bot | N/A | **Grounded Assistant + citations + budget cap** |
| **Open Portable ZIP Backup** | Paid PDF/CSV | CSV | Verified Docs (ZIP) | Paid PDF/CSV | CSV/HTML | CSV | Not Verified | Paid PDF | N/A | Export | Export | **Free versioned ZIP + SHA-256 verified** |
| **Public QR Passport (Allow-Listed)** | Item QR | QR labels | N/A | N/A | QR labels | Appless QR | N/A | N/A | Transfer | N/A | N/A | **Private-by-default hashed QR allow-list** |

---

## 4. Customer Feedback Evidence & LIFTO Design Responses

| Competitor | Platform & Date Context | Rating / Sample Context | Issue / Praise Summary | Confidence & Limitation | Specific LIFTO Design Response |
| --- | --- | --- | --- | --- | --- |
| **Sortly** | Official Help & Capterra/G2 reviews (2024–2026) | High overall ratings, recurring sync/pricing complaints | Lag between mobile and web dashboards; reinstalling before manual "Full Sync" causes data loss; steep business pricing jumps | High (confirmed in Sortly’s own sync troubleshooting docs) | **Cloud-first writes in Stage B** with explicit sync queue state indicator; never silently drop unsynced local changes; consumer-friendly household pricing |
| **HomeZada** | App Store / Google Play reviews & Terms (2024–2026) | Mixed (praised templates; frequent 1-star billing reviews) | Missing direct in-app cancel button on mobile; rigid no-refund annual auto-renewals; aggressive paywall prompts on first login | High (corroborated by HomeZada’s support-email cancellation & no-refund terms) | **Self-serve one-click cancellation** in Settings -> Billing; transparent billing dates; downgrade preserves read & full ZIP export access forever |
| **Itemtopia** | Apple App Store reviews (2024–2026) | Generally positive, recurring UI glitch complaints | Overlapping/disappearing custom fields during setup; cross-device sync hiccups; rigid annual refund policy; 20-item free cap hits immediately | Moderate (individual App Store reviews, small sample) | **Strict Zod-validated forms**, generous local free tier with zero item caps, deterministic layout without fragile overlapping custom-field grids |
| **Nest Egg** | Apple App Store reviews (2024–2026) | Strong ratings on barcode speed; migration complaints | Confusion between local/Lite/Cloud apps; CSV import errors losing photo links; click-heavy multi-tap photo flow | Moderate (App Store reviews across app versions) | **Single unified codebase** across Stage A and Stage B; automated resumable ZIP + two-step cloud migration preserving all images & hashes; 1-tap camera/upload |
| **Encircle & Centriq** | Reddit (`r/homeowners`, `r/smarthome`), AlternativeTo (2024–2026) | Widespread user backlash on closures | Sudden shutdown of Centriq and discontinuation of Encircle’s free consumer tier left homeowners scrambling to rescue records | High (confirmed by shutdown notices & competitor migration tools) | **Existential portability guarantee:** Stage A works offline without servers, and both Stage A & B offer full self-serve ZIP export (`manifest.json` + JSON + raw files) at any time |
| **Dib / AI Apps** | Reviews & product discussions (2025–2026) | Positive on convenience; caution on AI accuracy | AI-extracted valuations, categories, and product details occasionally misidentify models and require user correction | High (universal across OCR/vision-based apps) | **Mandatory Verification Screen** (`InvoiceDraft` -> user review); never overwrite user-confirmed fields; deterministic code (never LLMs) computes money, dates, and health |

---

## 5. Strategic Synthesis

1. **Market Table Stakes (Must Have):** Visual photo/room organization, fast mobile receipt/photo capture, barcode/OCR assist, warranty expiry alerts, multi-device web+mobile access, CSV/PDF insurance reports.
2. **Commonly Paywalled (Opportunities for Trust):** Multi-property tracking, household member sharing, document search, AI assistants, and full data backups.
3. **Repeated Usability Complaints to Avoid:** Confusing local-vs-cloud product splits (Nest Egg), sneaky auto-renewal / hard-to-cancel billing (HomeZada), sudden platform shutdown lock-in (Centriq/Encircle), silent sync loss (Sortly), and unverified AI hallucinations (Dib).
4. **LIFTO’s Defensible Differentiation:**
   - **Purchase-to-Ownership Spine:** Connects `Purchase -> LineItems -> Assets -> Multi-Coverage -> MaintenancePlans -> ServiceLogs -> Timeline`, rather than flat item lists or standalone receipt folders.
   - **Three-Part Trust Model:** Immutable original bytes + SHA-256 ingestion hash (`integrity`), mandatory user confirmation (`verified`), and external issuer authenticity (`authenticity`).
   - **True Local-First Ownership + Portable ZIP:** Zero-account Stage A + verified ZIP export removes Centriq/Encircle shutdown fear.
   - **India-First Ready Core:** Native `INR` minor units, GSTIN / tax fields, `DD/MM/YYYY` + ISO `YYYY-MM-DD` handling without hardcoding India into the global schema.
5. **What NOT to Copy:** Sortly’s warehouse pick-lists/stock counts, HomeZada’s mortgage/equity calculators, Scanlily’s forced physical sticker dependency, or aggressive dark-pattern paywalls.

---

## 6. Source Register (Competitor Appendix)

| Source | URL / Identifier | Accessed |
| --- | --- | --- |
| Itemtopia site, media assets & App Store | `https://www.itemtopia.com/home-3`, `https://www.itemtopia.com/media-assets`, `https://apps.apple.com/app/id952405279` | 2026-12-21 |
| Sortly pricing & sync support docs | `https://www.sortly.com/`, `https://www.capterra.com/p/169199/Sortly-Pro/pricing/` | 2026-12-21 |
| iMaintain.ai consumer home platform | `https://imaintain.ai/` | 2026-12-21 |
| HomeZada plans, features & terms | `https://www.homezada.com/` | 2026-12-21 |
| Nest Egg & Nest Egg Lite listings | `https://nestegg.cloud/`, Apple App Store listings | 2026-12-21 |
| Scanlily pricing & features | `https://www.scanlily.com/`, G2 / Capterra | 2026-12-21 |
| Dib home management | `https://www.dib.io/` | 2026-12-21 |
| VaultlyKeep | `https://vaultlykeep.com/`, Indie Hackers | 2026-12-21 |
| Your Product Passport | `https://yourproductpassport.com/`, Apple App Store | 2026-12-21 |
| Homer & Centriq/Encircle shutdown reports | `https://homer.co/`, AlternativeTo, Reddit | 2026-12-21 |
| UnderMyRoof | `https://binaryformations.com/`, Apple App Store | 2026-12-21 |
