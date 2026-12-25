# TEFF Beauty Salon — Management & Booking Platform

Production: https://teffbeauty.com

TEFF is a custom salon-management and online-booking platform developed for TEFF Beauty Salon in El Poblado, Medellín, Colombia.

The application connects customer bookings, technician scheduling, salon operations, checkout, financial records, inventory, payroll, customer history, and operational reporting.

**Status:** Live in Production
**Last documentation update:** December 15, 2026
**Business timezone:** America/Bogota
**Currency:** Colombian pesos (COP)

## Technology Stack

| Layer                    | Technology                          |
| ------------------------ | ----------------------------------- |
| Framework                | Next.js 16.4.6 (App Router)         |
| Frontend                 | React 19.2.8, TypeScript            |
| Styling                  | Tailwind CSS 4                      |
| Database                 | PostgreSQL on Neon                  |
| ORM                      | Prisma 7.10.0                       |
| Authentication           | Auth.js / NextAuth                  |
| Hosting                  | Vercel                              |
| Media storage            | Vercel Blob                         |
| Notifications            | Web Push                            |
| Calendar                 | Google Calendar API                 |
| Reviews                  | Google Business Profile integration |
| Messaging infrastructure | WhatsApp / WAIA Connect             |

## Application Roles

### OWNER

Full administrative access, including:

- Salon operations and appointments
- Checkout and sales
- Technician and service management
- Inventory and cashbox
- Payroll, commissions, deductions and payments
- Operating expenses and financial reporting
- Customer records and Google Reviews

### RECEPTIONIST

Operational access, including:

- Staff Agenda and appointment management
- Quick Booking
- Customer profiles
- Checkout and sales
- Cashbox operations
- Inventory
- Authorized receptionist reporting

Payroll administration and OWNER-only financial functions remain restricted.

Technicians are represented in the database for scheduling, qualifications, production, commissions and tips. They do not currently require application accounts.

## Implemented Features

### Public Booking

Route: `/book`

- Customer-facing service catalog
- Multiple services and compatible add-ons
- Qualified technician selection
- "Any Technician" automatic assignment
- Availability and conflict validation
- Technician schedule-block enforcement
- Colombian holiday-aware scheduling
- International phone-number handling
- Customer matching using normalized phone numbers
- Booking confirmation with service itinerary, pricing and technician details
- Location information and directions
- Responsive mobile booking interface
- Optional reference photo uploads for eligible nail, lash and brow services
- Guest photo uploads with valid phone-number validation
- Photo preview, replacement and removal before confirmation
- Client-side image preparation and server-side WebP optimization
- Private image storage with authenticated staff access
- Bilingual upload error handling
- Upload limits of 10 attempts per IP and 5 per phone per hour

#### TEFF Experiences — January 2027 launch preparation

- Dedicated, compact Experiences entry on both Spanish and English booking
  pages, retaining the existing categories and reservation steps.
- Five service combinations: TEFF Classic, TEFF Signature, TEFF Gentleman,
  TEFF Spa Experience and TEFF Luxury.
- Prices and estimated durations are derived from the active booking catalog,
  not fixed discounts. Luxury contains Rubber Base and Spa Pedicure only.
- Selecting an experience adds its individual service IDs to the existing
  selection without duplicates; customers may add other services and compatible
  add-ons using the normal flow.
- Existing technician qualification, availability, booking submission,
  checkout, commission and Rewards logic remain unchanged.
- A combination is offered only when both active services are available
  and share a qualified bookable nail technician.
- No additional API requests, database migrations or infrastructure services.
- Before launch, update the service catalog to the approved 2027 prices and
  names, and create and assign Manicure Spa / Spa Manicure. The Spa Experience
  is hidden until that service and its technician assignment are available.
- The existing manually applied gel combination promotion is unchanged;
  review its retirement separately before the January launch.

#### Public Booking Performance — December 15, 2026

- Consolidated five public catalog requests into one endpoint:
  `/api/booking/catalog`.
- Added a conservative 30-second Vercel CDN cache for successful
  public catalog responses.
- Preserved live, uncached appointment availability through
  `/api/booking/availability?date=YYYY-MM-DD`.
- Load availability only when customers reach the scheduling stage.
- Retrieve unavailable time intervals only for the selected date.
- Cancel outdated availability requests when the selected date changes.
- Clear previously selected times when changing dates or editing the
  booking configuration.
- Prevent customers from continuing with an unavailable selected time.
- Restrict public employee responses to ID, name and active status.
- Retire unrestricted public appointment and schedule-block
  availability queries while preserving authenticated staff functionality.
- Added bilingual catalog and availability loading and error states.
- Reduced initial booking API requests from eight to two.
- No additional dependencies, infrastructure subscriptions or database migrations.

Verification:

- TypeScript and Git whitespace checks passed.
- 20 existing booking and confirmation tests passed.
- Six additional isolated API checks with simulated database responses passed.
- Local browser verification reached the final reservation review screen.
- Date changes correctly cleared previously selected appointment times.
- No test reservation was submitted and no production data was modified.

Limitations:

- CDN cache behavior must be verified after deployment.
- Multi-technician switching was not verified in the browser because
  the local fixtures contained limited technician assignments.
- Catalog prices may briefly be outdated following a catalog update.
  Reservation processing continues to use authoritative database prices.

### Background Automation Optimization — December 15, 2026

- Temporarily removed three disabled TEFF Rewards cron schedules
  before the January 2, 2027 program launch.
- Preserved all worker endpoints, authorization checks, execution
  flags and database safety controls.
- Changed Google Calendar fallback synchronization from every
  15 minutes to every 20 minutes.
- Preserved event-triggered Google Calendar synchronization.
- Aligned Calendar fallback execution with the existing
  10-minute WhatsApp schedule.
- Reduced scheduled cron invocations from 918 to 222 per day.
- No additional dependencies, infrastructure subscriptions
  or database migrations.

#### Required before TEFF Rewards activation

The January 2 release restores the following schedules in vercel.json
with lower-frequency notification and reconciliation maintenance:

- `/api/cron/loyalty-notifications` — `*/10 * * * *`
- `/api/cron/loyalty-wallet-sync` — `*/5 * * * *`
- `/api/cron/loyalty-wallet-reconciliation` — `*/30 * * * *`

Verify all three scheduled workers after production deployment. Together
with the existing jobs, the launch cadence schedules 702 invocations/day
instead of 894 with the original restoration schedule. See
[the January 2027 launch checklist](docs/TEFF_2027_LAUNCH.md).

#### Limitations

- Scheduled Google Calendar recovery may take up to five
  additional minutes.
- Actual Neon compute savings must be measured following deployment.
- The pre-launch disabled schedules are restored on January 2 at the
  revised cadence above.
- WhatsApp delivery frequency remains unchanged.

### Database Index Optimization — December 15, 2026

Added six B-tree indexes to frequently queried database fields:

- Appointment: date.
- Appointment: employeeId and date.
- Appointment: bookingId.
- Appointment: customerId and status.
- EmployeeScheduleBlock: date.
- Sale: createdAt.

These indexes support appointment availability, technician
scheduling, customer history, reservations and sales reporting.

Verification:

- All 86 migrations successfully applied to local PostgreSQL.
- All six new indexes verified in the database.
- PostgreSQL used the new schedule-block date index.
- Synthetic benchmark using 100,000 appointment records:
  - Without index: 5.148 ms.
  - With index: 0.122 ms.
  - Approximately 42.2 times faster.
  - Both queries returned the same 46 matching records.
- Synthetic benchmark data was rolled back.
- TypeScript, production build and legal verification passed.

Limitations and deployment requirements:

- Synthetic benchmark results do not represent production latency.
- Existing business logic and historical records remain unchanged.
- Indexes introduce some additional storage and write overhead.
- Apply the index migration during a low-traffic period.
- Verify production migration status and index creation.
- No additional infrastructure subscriptions are required.

### Staff Performance Optimization — December 15, 2026

- Daily agenda retrieves only the selected calendar date.
- Upcoming appointments retrieve only current and future dates.
- Customer visit counts are calculated directly in PostgreSQL.
- Reservation confirmations retrieve only the requested booking.
- Obsolete agenda requests are cancelled when changing dates.
- Employee data is loaded once when opening the agenda.
- Reception refresh events are combined to avoid duplicate requests.
- Reception summary polling is disabled outside the summary tab.
- Staff appointment responses remain private and uncached.
- Existing API modes remain backward compatible.

#### Verification

- 64 targeted automated tests passed.
- TypeScript validation passed.
- Customer visit counts match existing historical grouping.
- Daily agenda, upcoming list, calendar and Reception dashboard
  verified in Chrome using local PostgreSQL.
- Daily agenda response reduced from 34,414 to 7,394 JSON characters
  for the tested date (78.5% reduction).
- Upcoming endpoint excluded all 34 historical appointment records
  when no future reservations existed.

#### Limitations

- Local payload measurements do not represent production latency
  or compressed network transfer sizes.
- Upcoming browser testing used an empty future appointment list.
- Automatic Reception refreshes are delayed by 150 ms to combine
  closely spaced browser events.
- Actual compute and request savings require production measurement.
- No new dependencies, database migrations or infrastructure
  subscriptions are required.

### Frontend Performance Optimization — December 15, 2026

- Defer international phone validation until service selection is confirmed.
- Preserve full international phone validation rules.
- Lazy-load staff quick-booking and reservation confirmation components.
- Lazy-load Rewards sign-in and booking reference photo components.
- Load image compression and image generation libraries on demand.
- Avoid repeated phone parsing and country list calculations.
- Remove unused Geist and Geist Mono font downloads.
- Preserve the existing Arial-based interface.
- Explicitly configure the Turbopack project root.

#### Measured production build improvements

| Page             | Gzip estimate before | Gzip estimate after | Reduction |
| ---------------- | -------------------: | ------------------: | --------: |
| Public booking   |            212.4 KiB |           153.8 KiB |     27.6% |
| Staff agenda     |            227.3 KiB |           166.9 KiB |     26.6% |
| Inventory        |            168.9 KiB |           150.0 KiB |     11.2% |
| Customer profile |            170.4 KiB |           151.6 KiB |     11.0% |

- Public booking HTML-referenced JavaScript reduced by 23.3%.
- Font preloads reduced from two to zero.
- Turbopack project root warning resolved.

#### Verification

- 35 targeted automated tests passed.
- TypeScript, production build and legal verification passed.
- Local production build tested in Chrome.
- Colombian and international phone validation verified.
- Invalid numbers and explicit no-phone booking flow verified.
- Staff quick-booking lazy loading verified.
- Inventory and customer profiles verified.

#### Limitations

- Bundle measurements are local build estimates, not network timings.
- Deferred libraries load when their features are needed.
- Actual image uploads and confirmation image generation were not
  exercised during the read-only browser smoke tests.
- Authenticated Rewards enrollment remains disabled.
- No new dependencies, database migrations or infrastructure
  subscriptions are required.

### Upcoming Appointments

Route: `/staff/upcoming`

Available to Owner and Receptionist.

- Reservation-centered appointment cards with grouped services
- Interactive monthly calendar and chronological list views
- Remembered view preference
- Expandable appointment dates
- Search by customer name, phone number and reservation number
- Quick date filters and custom date ranges
- Technician, service category and appointment status filters
- Dynamic reservation, service and unique customer counts
- Owner-only projected revenue with separate pending amounts
- Customer visit history and TEFF Rewards membership indicators
- WhatsApp contact shortcuts
- Private customer reference photo viewer
- Individual appointment and whole-reservation rescheduling
- Technician availability and scheduling conflict protection
- Reservation cancellation with confirmation and stale-data protection
- Google Calendar and WhatsApp notification synchronization

Booking photo uploads require migration
`20261213220000_add_booking_photo_rate_limits`,
`CUSTOMER_PHOTOS_BLOB_READ_WRITE_TOKEN` and
`TEFF_LOYALTY_AUTH_SECRET`.

### Staff Agenda and Quick Booking

Route: `/staff`

- Daily reservation-centered agenda ordered chronologically
- One card per reservation, including multi-technician bookings
- Independent reservations for customers with multiple same-day visits
- Technician filtering that preserves complete reservation visibility
- Receptionist-created appointments
- Simplified arrival-to-checkout workflow without a separate service-start action
- Consolidated check-in and checkout actions for multi-service reservations
- Reservation-wide undo arrival and cancellation
- Individual technician reassignment and appointment rescheduling
- Individual service cancellation with confirmation
- Protected deletion of accidentally created unfinished appointments
- Compact expandable reservation management controls
- Color-coded appointment status indicators
- Schedule management and unavailable-time blocks
- Completed appointment and finalized-sale views
- Staff booking confirmation interface

The Staff Agenda was refactored into focused components in November 2026, including `AppointmentCard`, `QuickBookingModal`, `AppointmentManagementControls`, `AppointmentStatusActions`, and `FinalizedSalesSection`.

In December 2026, the agenda was redesigned around customer reservations to reduce duplicate cards, simplify reception workflows, and preserve individual service management.

### Receptionist Operations

Route: `/receptionist`

- Daily operating metrics
- Upcoming and current appointments
- Booking notification management
- Technician production reporting
- Weekly and monthly sales progress
- Technician activity details

The existing Receptionist Dashboard is implemented and deployed. A redesigned daily operating dashboard with consolidated tasks and more advanced workflows is a future enhancement.

### Checkout and Sales

Routes: `/staff/checkout/[id]`, `/sales`, `/staff/historical`

- Editable services and compatible add-ons
- Authorized checkout price adjustments
- Discounts and service promotions
- Cash, Bold/card, bank transfer and split payments
- Technician attribution for completed services
- Commission calculation
- Separate technician-tip accounting
- Final sale line-item snapshots
- Historical appointment and sale entry
- Consolidated checkout for multi-technician reservations
- Cancelled-service exclusion from checkout and commission calculations
- Server-side validation of complete reservation membership
- Transactional revalidation of appointment status and financial inputs
- Duplicate-checkout and stale-checkout protections
- Safe return to the agenda without recording a sale
- Protection of finalized appointments and associated financial records
- Protection of reviewed and paid payroll periods
- Sales reporting and finalized-sale visibility

#### Unified Checkout Experience — December 2026

Regular checkout and historical sales share reusable interface components:

- Searchable service catalog with category filters.
- Compact service cards with editable prices and qualified technician selection.
- Contextual add-ons associated with their parent services.
- Independent editing and removal of identical add-on occurrences.
- Conditional gel combination promotion and collapsible manual discounts.
- Technician-specific cash and electronic tips.
- Preservation of entered tips when technician assignments change.
- One-tap payment allocation for Cash, Bold and Transfer.
- Mixed payments with remaining-balance allocation.
- Shared electronic tip payment validation in the interface and both sales APIs.
- Responsive financial summary with sticky desktop and mobile controls.
- Unsaved-change protection and confirmation before leaving checkout.

Financial safeguards:

- Service and add-on revenue must be correctly attributed.
- Electronic payment allocations must cover their corresponding tips.
- Cash tips are recorded as directly paid to technicians.
- Electronic tips remain payable through the existing payroll workflow.
- Bold processing fees remain separate from service revenue and commissions.
- Historical sales preserve their selected transaction date and require confirmation before registration.
- Existing server-side authorization and financial validation remain mandatory.

Attributed regular checkout remains controlled by its server-side feature flag.

#### Group Checkout — December 2026

From **Agenda → Cobro grupal**, the Owner or Receptionist can select ready
visits for two or more customers on the selected agenda date. Each visit
keeps its own sale, technician commissions, tips, and TEFF Rewards history.

The group summary combines cash, transfer, and Bold allocations. The Bold
fee is calculated once on the combined Bold amount and allocated across the
sales. If any visit fails checkout validation, the entire group is rolled back.

Verified locally with PostgreSQL and through the receptionist browser flow.
A separate Rewards-enabled database test verified that each customer received
one stamp and one qualifying visit linked to their own sale.

### Payroll

Route: `/admin/payroll`

OWNER-only functionality:

- Monday–Sunday payroll periods
- Technician production and commissions
- Tips, bonuses, loans and deductions
- Fixed compensation where configured
- Draft, review and settlement workflow
- Locked payroll periods and reconciliation
- Manual payment recording
- Zero-balance settlement
- Duplicate-payment and transaction protections

**Important:** TEFF records payments made outside the application. It does not initiate bank transfers or pay employees automatically.

### Cashbox

Route: `/cashbox`

- Cash balance tracking
- Cash movement registration
- Physical cash counts
- Technician loans
- OWNER-authorized cash adjustments and deposits
- Movement history and reconciliation controls

### Inventory

Route: `/inventory`

- Inventory product management
- Categories and stock quantities
- Low-stock and out-of-stock indicators
- Shopping list
- Restock, usage, damage and correction movements
- Movement audit history
- Product archive and restoration
- Inventory images

### Expenses and OWNER Reporting

Routes: `/admin`, `/admin/expenses`

- Daily, weekly and monthly reporting
- Technician production reporting
- Sales goals and progress indicators
- Payment-method summaries
- Expense categories and operating expenses
- Recurring expense management
- Expense receipts and review workflows
- Profit-and-loss calculation infrastructure

Financial reporting should distinguish salon revenue, technician earnings, tips, cash movements and operating expenses.

### Google Calendar

**Status:** Implemented and operationally verified.

- Google authorization and calendar connection
- Appointment synchronization through a job queue
- Calendar event creation and updates
- Cancellation and technician reassignment handling
- Technician-specific event colors
- America/Bogota scheduling

Implementation: `src/lib/google-calendar/`

### Google Reviews

**Status:** Implemented, including review synchronization and Spanish translation.

Route: `/reviews`

- Connected Google Reviews data
- Review synchronization and statistics
- Review sorting and display
- Spanish translation
- Translation caching and quota controls
- Google Reviews connection management

Implementation: `src/lib/google-reviews/`

### Notifications and WhatsApp

- Web Push support for new customer reservations
- Authorized staff device subscriptions
- Background notifications
- WhatsApp notification models, queue, templates, validation and worker infrastructure
- Guests can opt in to WhatsApp updates for a single online booking. Signed-in TEFF Rewards members can save an appointment WhatsApp preference for future online bookings made with their verified number and change it in Rewards preferences. Rewards communications have their own setting.

**WhatsApp sending availability is configuration-dependent.** The presence of the integration code does not mean automated sending is enabled in Production.

#### TEFF Rewards reminder maintenance

- Daily reminder maintenance at 9:00 AM Colombia time (14:00 UTC).
- Cron endpoint: `/api/cron/loyalty-reminders`.
- Protected by `CRON_SECRET` and independently controlled by
  `TEFF_LOYALTY_REMINDERS_ENABLED`, disabled by default.
- Seven-day reward reminders support recovery between 2 and 7
  calendar days before expiration.
- One-day reward reminders remain digital-only.
- Stamp inactivity reminders support recovery between 1 and 30
  calendar days before expiration.
- Deterministic event keys and database uniqueness prevent
  duplicate notification creation.
- Bounded batch processing with a cooperative 30-second
  execution budget.
- Production execution restricted to Vercel production deployments.
- Preview deployments are blocked, and local execution requires
  the isolated PostgreSQL development database.
- Reminder maintenance creates notification records but does
  not send external WhatsApp messages.

**Verification:** All nine targeted reminder assertions passed,
and the complete local cron endpoint returned HTTP 200.

#### TEFF Rewards WhatsApp delivery

Implemented December 4, 2026. Planned customer launch:
January 2, 2027.

Rewards notifications use WAIA Connect through the existing
WhatsApp connection and authenticated webhook.

Supported WhatsApp notifications:

| Event                      | Approved WAIA template               |
| -------------------------- | ------------------------------------ |
| Member welcome             | `teff_rewards_bienvenida`            |
| Milestone reward unlocked  | `teff_rewards_recompensa_disponible` |
| Reward expiration reminder | `teff_rewards_recompensa_por_vencer` |
| Stamp inactivity reminder  | `teff_rewards_sellos_por_vencer`     |

All four templates are approved by Meta in `es_CO` and
classified as MARKETING.

Stamp-earned notifications and one-day reward expiration
reminders remain digital-card-only.

##### Consent and eligibility

- Rewards WhatsApp consent is independent of appointment
  WhatsApp consent and OTP authentication.
- Membership enrollment and authentication do not automatically
  authorize Rewards WhatsApp messages.
- Delivery requires an active program, eligible membership,
  verified phone and explicit Rewards WhatsApp consent.
- Eligibility is checked before claiming and immediately
  before submitting a message to WAIA.
- Withdrawal of consent cancels unsent notifications while
  preserving previously accepted delivery history.
- Issued reward terms are used for template parameters.
- Fixed-template reward terms must match the actual issued
  benefit before delivery.

##### Delivery and reliability

- Cron endpoint: `/api/cron/loyalty-notifications`.
- Scheduled every ten minutes at the January 2027 launch.
- Maximum five candidates per execution.
- Cooperative 30-second execution budget.
- Vercel function duration limit of 60 seconds.
- Maximum three delivery attempts.
- Safe retry delays of one and five minutes.
- Deterministic WAIA idempotency keys.
- Atomic queue claims prevent concurrent duplicate processing.
- Uncertain provider outcomes are not automatically retried.
- Interrupted claims are recovered without automatic resending.
- Existing appointment and OTP delivery remain independent.

##### Provider status tracking

Notification lifecycle:

`PENDING → PROCESSING → ACCEPTED → SENT → DELIVERED → READ`

Notifications may also become `FAILED` or `CANCELLED`.

Provider acceptance is recorded separately from actual sending
and delivery. WAIA status receipts are handled through
`/api/webhooks/waia`.

Duplicate and older receipts cannot regress notification status.
Provider failures and held messages are retained for review.

The Owner notification dashboard includes acceptance statistics,
processing details and provider delivery diagnostics.

##### Activation controls

| Environment variable                       | Pre-launch value |
| ------------------------------------------ | ---------------- |
| `TEFF_LOYALTY_AUTH_ENABLED`                | `false`          |
| `TEFF_LOYALTY_REMINDERS_ENABLED`           | `false`          |
| `TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED` | `false`          |
| `TEFF_LOYALTY_WHATSAPP_SEND_ENABLED`       | `false`          |
| `TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE`  | `disabled`       |

Supported delivery modes:

- `disabled`: No notification delivery.
- `local-test`: Simulated delivery against the isolated local
  PostgreSQL history test database.
- `waia`: Explicitly authorized Vercel production delivery.

Production delivery requires the approved production database
endpoint, valid WAIA configuration and all applicable
enablement flags.

Do not enable public enrollment or live Rewards communications
until the launch is explicitly authorized.

##### Verification

Completed December 4, 2026:

- Ten WAIA template mapping assertions passed.
- Seven local delivery worker scenarios passed.
- Mocked WAIA provider contract and safety test passed.
- Six local provider acceptance and receipt scenarios passed.
- Local Prisma migrations applied successfully.
- One authorized welcome message was accepted by WAIA and
  successfully received on the owner's personal WhatsApp.

Synthetic fixtures were removed and original local settings
and consent were restored.

The complete production queue-to-webhook lifecycle, simultaneous
worker stress testing and remaining live template deliveries
have not yet been verified.

Production activation remains pending.

### TEFF Rewards — Apple and Google Wallet

Shared infrastructure implemented December 7, 2026.
Apple Wallet issuance infrastructure implemented December 10, 2026.

**Status:** Under development on `feature/teff-rewards-wallet`.
Apple and Google Wallet issuance, synchronization and customer controls
are implemented. Google approved the TEFF loyalty class. A synthetic pass
was saved and updated in Google Wallet on the web, and API readback
verified redaction after revocation. Native Android verification, genuine
Apple signing, APNs delivery and production activation remain pending.

Customers will be able to save their TEFF Rewards membership
card to Apple Wallet or Google Wallet without installing a
dedicated TEFF mobile application.

#### Shared Wallet infrastructure

- Independent Apple and Google Wallet activation controls.
- Identity-bound pass generations using HMAC-SHA256 fingerprints.
- Opaque pass identifiers independent of customer information.
- Secure Apple pass authentication token derivation and verification.
- One non-revoked pass per membership and provider, enforced
  through a PostgreSQL partial unique index.
- Historical revoked pass preservation.
- Temporary suspension and reinstatement for matching identities.
- Permanent pass revocation when verified identity changes.
- Redacted content for unavailable and revoked passes.
- Authoritative balance calculation through the existing Rewards engine.
- Customer session-independent background synchronization.

#### Synchronization and reconciliation

Wallet synchronization scheduling is integrated with:

- Qualifying checkout activity.
- Stamp accumulation and milestone reward issuance.
- Reward redemption, including paused-program redemption.
- Sale corrections and refund registration.
- Refund reconciliation.
- Administrative review creation and resolution.
- Program pause, resume and configuration updates.

Optional scheduling uses PostgreSQL savepoints to isolate
recoverable Wallet errors from essential business operations.

Synchronization safeguards:

- Persistent synchronization jobs and atomic claims.
- Revision-safe completion and content hash persistence.
- Maximum three synchronization attempts.
- Retry delays of one and five minutes.
- Fifteen-minute interrupted-claim recovery threshold.
- Uncertain provider outcomes preserved for explicit reconciliation.
- Maximum five synchronization jobs per execution.
- Cooperative 30-second execution budget.

Periodic reconciliation:

- Deterministic content comparison to avoid unnecessary updates.
- Maximum twenty passes per reconciliation execution.
- Sixty-minute normal per-pass reconciliation interval.
- Fifteen-minute reconciliation error backoff.
- Chronological candidate scheduling.
- Detection of expired benefits, membership restrictions,
  identity changes and missed event-driven updates.

Protected reconciliation endpoint:

`/api/cron/loyalty-wallet-reconciliation`

The endpoint requires `CRON_SECRET` and independent feature
authorization. Its Vercel cron schedule is not yet registered.

#### Apple Wallet issuance

Implemented December 10, 2026:

- Native Apple Wallet store-card membership format.
- Official TEFF green and gold branding.
- Static icon and logo assets at three display resolutions.
- Dynamic membership stamp artwork generated using Sharp.
- Available stamp progress and reward counts.
- First-name-only customer personalization.
- Redacted artwork and fields for unavailable passes.
- Opaque QR identifiers that do not authorize redemption.
- Server-side pass metadata generation.
- Certificate validity, issuer, identity and private-key checks.
- In-memory signed `.pkpass` generation using PassKit Generator.
- Targeted Next.js output file tracing for Wallet artwork.

Authenticated download endpoint:

`POST /api/wallet/apple/download`

Issuance safeguards:

- Existing TEFF Rewards customer session authentication.
- Independent Apple Wallet feature authorization.
- Same-origin request validation.
- Persistent IP and authenticated member rate limits.
- Reuse of eligible identity-bound pass generations.
- Certificate validation before persistent pass creation.
- Pass signing outside database transactions.
- Final session, identity, revision and content revalidation.
- Private, non-cacheable binary responses.
- Sanitized errors without customer information or credentials.

Signing dependencies:

- `passkit-generator@3.7.1`
- `sharp@0.35.5`

Genuine Apple certificate signing and native device installation
remain unverified.

#### Wallet issuance rate limiting

Persistent PostgreSQL fixed-window counters protect Wallet
issuance without requiring Redis or another external service.

| Scope               | Maximum requests | Window     |
| ------------------- | ---------------: | ---------- |
| Member short window |                5 | 10 minutes |
| Member daily window |               20 | 24 hours   |
| Request IP          |               30 | 60 minutes |

Rate-limiting safeguards:

- Independent Apple and Google Wallet counter namespaces.
- HMAC-SHA256 counter identifiers.
- No raw IP addresses, phone numbers or session tokens stored.
- PostgreSQL advisory locks for concurrent counter creation.
- Row-level locks for safe counter updates and cleanup.
- ReadCommitted transactions for current counter visibility.
- Database clock normalized to Unix epoch milliseconds.
- Counter transactions committed before pass signing.
- HTTP 429 responses with Retry-After guidance.
- Automatic counter renewal after expiration.

Expired counters are retained for 24 hours after expiration.
The existing Wallet reconciliation worker removes up to 250
obsolete counters per execution using FOR UPDATE SKIP LOCKED.

Cleanup failures do not interrupt pass reconciliation.
Cleanup requires enabled Wallet synchronization and execution
of the reconciliation worker.

Fixed windows permit bursts around window boundaries.
Automatic provider pass updates do not consume customer
issuance allowances.

#### Wallet activation controls

| Environment variable                         | Pre-launch value |
| -------------------------------------------- | ---------------- |
| `TEFF_LOYALTY_APPLE_WALLET_ENABLED`          | `false`          |
| `TEFF_LOYALTY_GOOGLE_WALLET_ENABLED`         | `false`          |
| `TEFF_LOYALTY_WALLET_SYNC_ENABLED`           | `false`          |
| `TEFF_LOYALTY_WALLET_RECONCILIATION_ENABLED` | `false`          |

Security configuration:

- `TEFF_LOYALTY_WALLET_IDENTITY_SECRET`
- `TEFF_LOYALTY_APPLE_WALLET_TOKEN_SECRET`

Both secrets require 32 random bytes encoded as 64 hexadecimal
characters. Production secrets must never be committed.

Apple Wallet signing configuration:

- `TEFF_LOYALTY_APPLE_PASS_TYPE_IDENTIFIER`
- `TEFF_LOYALTY_APPLE_TEAM_IDENTIFIER`
- `TEFF_LOYALTY_APPLE_SIGNER_CERT_BASE64`
- `TEFF_LOYALTY_APPLE_SIGNER_KEY_BASE64`
- `TEFF_LOYALTY_APPLE_WWDR_CERT_BASE64`
- `TEFF_LOYALTY_APPLE_SIGNER_KEY_PASSPHRASE` (optional)

Google Wallet configuration:

- `TEFF_LOYALTY_GOOGLE_WALLET_ISSUER_ID`
- `TEFF_LOYALTY_GOOGLE_WALLET_SERVICE_ACCOUNT_BASE64`

Use `scripts/loyalty/setup-google-wallet-class.ts` to check for the issuer's
`teff_rewards` class. Its `--create` option submits a missing class after
the logo is publicly accessible.

Wallet rate-limit identifiers reuse the existing
`TEFF_LOYALTY_AUTH_SECRET` with an independent HMAC namespace.

Signing certificates and private keys must remain server-side.
Actual provider credentials must never be committed to Git.

The proposed Apple Pass Type Identifier is
`pass.com.teffbeauty.rewards`, subject to Apple registration
and credential verification.

Wallet execution is restricted to the approved Vercel production
environment or explicitly isolated local PostgreSQL test database.

#### Database migrations

- `20261207190000_add_loyalty_wallet`
- `20261207210000_add_wallet_identity_generations`
- `20261207220000_add_wallet_reconciliation`
- `20261210195000_add_wallet_rate_limits`
- `20261210220000_add_apple_wallet_update_tags`
- `20261210230000_add_apple_wallet_push_checkpoint`

All six Wallet migrations have been successfully applied to
isolated local PostgreSQL.

Production migrations remain pending.

#### Verification

Completed December 7, 2026:

- Thirteen Wallet security unit tests passed.
- Nine transactional integration scenarios passed
  (ten tests including the parent test).
- Prisma schema validation and client generation passed.
- TypeScript compilation and Git whitespace validation passed.
- All sixty-six repository migrations applied successfully
  to isolated local PostgreSQL.
- Wallet uniqueness indexes and format constraints verified.
- Synthetic transactional fixtures rolled back successfully.

- Original local Rewards program status preserved.

Completed December 10, 2026:

- Official Apple Wallet artwork generated and visually reviewed.
- Dynamic stamp artwork previewed for zero through five stamps
  and revoked membership states.
- Apple Wallet issuance implementation passed TypeScript validation.
- Persistent Wallet rate-limit schema validated and migrated.
- All sixty-seven repository migrations applied successfully
  to isolated local PostgreSQL.
- Nine Wallet rate-limit integration scenarios passed
  (ten tests including the parent test).
- Short-window, daily and IP limit enforcement verified.
- Eight concurrent requests verified against the five-request
  member allowance.
- Provider and member counter isolation verified.
- Expired counter renewal verified.
- Obsolete counter cleanup verified.
- Concurrent cleanup and renewal verified.
- Disabled synchronization cleanup protection verified.
- Database timestamp conversion corrected using epoch milliseconds.
- Synthetic rate-limit counters removed after testing.

The rate-limit suite does not establish HTTP download behavior,
active-member issuance correctness or genuine Apple pass signing.

The Apple Wallet Web Service integration test passed against isolated
local PostgreSQL after migration 68. It exercised authorization checks,
registration and push-token rotation, device-scoped discovery, registration
and publication cursors, publication idempotency, and unregistration with
orphan-device cleanup. The test invoked the route handlers directly.
Signed pass retrieval, diagnostic callbacks and native iPhone behavior
still need runtime verification.

The Apple Wallet sync adapter passed local worker tests with simulated APNs
responses. The tests covered publication before sending, inactive-token cleanup,
token rotation, late registration during a push, and resuming delivery across
26 devices. Interrupted-job recovery was verified separately. The sync cron
route passed local authorization and disabled-state checks. Vercel is
configured for the January 2027 launch to run sync every five minutes
and reconciliation every thirty minutes. Genuine APNs delivery still needs verification.

The Rewards card displays the official Spanish or English Apple Wallet badge
when Apple Wallet is enabled. Local checks verified the form error redirect,
the JSON API error, cross-origin rejection, and the QR redirect to Rewards.
Successful download and installation still need verification on an iPhone.

Apple Wallet Web Service requests share an IP quota of 180 requests per
minute. Authenticated pass signing also has a separate quota of 12 requests
per minute per pass. Local tests verified both `429` responses and their
`Retry-After` headers. Customer issuance uses separate counters.

Google Wallet recovery was verified against the live provider using synthetic
cards and isolated local PostgreSQL. The inspection command is read-only by
default. `--confirm-redacted` closes a failed job after Google confirms
redaction. `--repair-redaction` sends a redacted replacement for a permanently
revoked pass and checks the result before closing the job.

#### Remaining implementation and verification

- Apple certificate registration and genuine pass signing verification.
- Independent Apple root certificate trust verification.
- Runtime verification of signed pass retrieval and diagnostic callbacks.
- Genuine APNs delivery verification.
- Verify the Apple Wallet button and signed pass download on an iPhone.
- Verify Google pass saving, updates and revocation in the native Android app.
- Prepare production operator access for the Google Wallet recovery command.
- Protection against stale external provider writes.
- Controlled security secret rotation.
- Active-program benefit rendering and authenticated issuance tests.
- Deployed Next.js Wallet asset tracing verification.
- Additional lifecycle and synchronization concurrency testing.
- Direct runtime testing of the partial unique index.
- Verify scheduled Wallet cron invocations after production deployment.
- Native iPhone installation and automatic pass update testing.
- Production migrations, deployment and explicit activation.

Shared integration tests used simulated provider outcomes and
redacted DRAFT-program content. They do not establish actual
Apple or Google delivery.

Installed Wallet passes may retain cached information while
devices are offline. TEFF checkout remains the authoritative
source for reward eligibility and redemption.

The planned TEFF Rewards customer launch remains January 2, 2027.

### TEFF Rewards campaign controls

The Owner can pause or resume birthdays and referrals independently under
Admin → Rewards → Configuración → Campañas. The audit log records each change.

- Pausing birthdays stops new reward issuance. After resuming, birthdays
  still inside their original reward window can qualify.
- Pausing referrals stops new referral links and new referral credits.
  Referrals already recorded can still qualify.
- Issued rewards retain their original terms and expiration dates.

## Branding and User Experience

TEFF uses a premium green brand palette:

- Primary green: `#1F5A43`
- Dark green hover: `#174632`
- Pale green highlight: `#EDF6F0`

The November 2026 branding release replaced the former rose-gold interface accents while preserving the existing layouts.

Service-category colors remain distinct:

- Uñas — Pink
- Pestañas — Purple
- Cejas y Depilación — Amber
- Estética — Green

The internal interface is designed primarily in Spanish and supports desktop, mobile and the salon's iPad.

## Application Structure

```text
src/
  app/
    admin/           OWNER administration
    api/             Protected and public API routes
    book/            Customer booking
    cashbox/         Cash operations
    catalog/         Service catalog
    inventory/       Inventory management
    receptionist/    Receptionist operations
    reviews/         Google Reviews
    sales/           Sales reporting
    staff/           Appointments, customers and checkout
  components/        Shared UI components
  lib/               Business logic and integrations
  generated/prisma/  Generated Prisma client

prisma/
  migrations/        Database migration history
  schema.prisma      Database models

scripts/             Development, testing and maintenance utilities
```

The Prisma schema includes models for bookings, appointments, sales, commissions, payroll, inventory, expenses, cashbox movements, Google integrations, WhatsApp notifications and more.

## Development and Database Safety

**CRITICAL: Never assume local commands use the Development database.**

The existing `DATABASE_URL` configuration can point to Neon Production. Prisma commands and the standard `npm run dev` script do not automatically switch to an isolated database.

Before executing database writes, migration commands, seed scripts, cleanup commands or operational tests, verify the active database environment.

### Approved Booking Development Server

```bash
node scripts/start-booking-test-server.cjs
```

Local URL: http://127.0.0.1:3102

This script:

- Validates approved Production and Development endpoints
- Uses `TEST_DATABASE_URL` as the running server's database connection
- Rejects unsafe configurations
- Uses a separate Next.js build directory
- Suppresses Web Push notifications during booking tests

### Other Test Servers

Checkout:

```bash
node scripts/start-checkout-test-server.cjs
```

Port: `3101`

**Requires a prepared checkout test fixture.** Do not run without verifying the fixture and its cleanup requirements.

Cashbox:

```bash
node scripts/start-cashbox-test-server.cjs
```

Port: `49647`

Both scripts validate the expected Neon environment before starting.

These are specialized testing environments, not a substitute for checking the database target before running standalone scripts.

### Code Validation

Run:

```bash
npx tsc --noEmit --incremental false
git --no-pager diff --check
```

Production build verification:

```bash
npm run build
```

The build generates the Prisma client and compiles the Next.js application. A successful build is not a substitute for application workflow testing.

### Database Migrations

Prisma configuration: `prisma7.config.ts`

Migration directory: `prisma/migrations/`

The repository contains 69 migration directories.

All 69 migrations have been applied to isolated local PostgreSQL.
The six Wallet migrations remain pending in Production.

Do not apply migrations, reset databases, run seeds or clean records without explicitly verifying the target environment and intended changes.

## Environment Configuration

Configuration values are supplied through environment variables and deployment settings.

Key names include:

- `DATABASE_URL`
- `TEST_DATABASE_URL`
- `AUTH_SECRET`
- `AUTH_URL`
- `CRON_SECRET`
- `NEXT_PUBLIC_GOOGLE_MAPS_STATIC_API_KEY`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT`
- `TEFF_GOOGLE_CALENDAR_*`
- `TEFF_GOOGLE_REVIEWS_*`
- `TEFF_WHATSAPP_*`
- `TEFF_LOYALTY_AUTH_ENABLED`
- `TEFF_LOYALTY_REMINDERS_ENABLED`
- `TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED`
- `TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE`
- `TEFF_LOYALTY_WHATSAPP_SEND_ENABLED`
- `WAIA_*`
- Vercel Blob storage tokens

Some integrations require additional enablement flags, OAuth credentials, encryption keys or scheduled workers.

**Never commit `.env` files, access tokens, passwords, database connection strings or private keys.**

## Deployment

Production website: https://teffbeauty.com

Hosting: Vercel
Source control: GitHub

Recommended release workflow:

1. Create a dedicated feature branch.
2. Inspect the existing implementation before editing.
3. Make focused, reviewed changes.
4. Run TypeScript, Git validation and the Production build.
5. Test relevant workflows against the approved Development environment.
6. Commit and push the verified changes.
7. Merge into `main`.
8. Deploy through the configured Vercel workflow.
9. Verify the live application.
10. Clean up the completed feature branch.

Do not assume a GitHub push does or does not trigger automatic deployment; verify Vercel configuration and deployment status.

## Recent Milestones

| Period         | Milestone                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------- |
| September 2026 | Original production MVP                                                                         |
| October 2026   | Expanded booking, inventory and payroll capabilities                                            |
| November 2026  | Google integration, staff workflow and operational improvements                                 |
| November 2026  | Staff Agenda component refactoring                                                              |
| November 2026  | Green branding deployed and Production-verified                                                 |
| December 2026  | Reservation-centered agenda and appointment recovery workflows implemented and locally verified |
| December 2026  | Unified regular checkout and historical sales redesign implemented and locally verified         |
| December 2026  | TEFF Rewards WAIA WhatsApp delivery infrastructure implemented                                  |
| December 2026  | Shared Apple and Google Wallet infrastructure implemented and locally verified                  |
| December 2026  | Apple Wallet issuance implemented and persistent Wallet rate limiting locally verified          |

The December 2, 2026 operational workflow improvements passed all nine planned local acceptance milestones, including reservation independence, multi-technician management, partial cancellation, financial integrity, appointment deletion protection, and stale-checkout rejection.

Testing was performed against isolated local PostgreSQL with external notification delivery disabled. Simultaneous transaction races were not stress-tested. Production deployment remains pending.

### December 2, 2026 — Checkout Redesign Verification

Regular checkout acceptance testing was performed using an isolated local
PostgreSQL database with external integrations and TEFF Rewards checkout disabled.

The attributed checkout test transaction was fully reconciled:

- Service revenue before discounts: COP 180,000.
- Manual discount: COP 10,000.
- Net sale revenue: COP 170,000.
- Technician commissions: COP 85,000.
- Total tips: COP 25,000.
- Bold processing fee: COP 6,000.
- Total customer collection, excluding directly paid cash tips: COP 191,000.
- Both appointments completed successfully.
- Both additional services retained their correct parent service and technician attribution.

Historical sales passed runtime acceptance and user-confirmed financial
reconciliation, including percentage discounts, mixed payments, transfer
tips and historical transaction dates.

Additional verification:

- Eight contextual add-on acceptance checks passed.
- Seven gel promotion calculation checks passed.
- Desktop and mobile checkout layouts verified.
- Unsaved-change confirmation and navigation checks passed.
- TypeScript and Git whitespace validation passed.

Known verification limitations:

- Gel promotion application and removal were not runtime-tested because
  local fixture catalog IDs differ from Production.
- Historical financial reconciliation was user-confirmed.
- Live TEFF Rewards checkout integration was not tested in this milestone.
- Browser back navigation and forced browser closure have platform limitations.
- Production activation and deployment remain pending.

### Fix #5 — Staff and Public Booking Improvements

- Added a shared international phone input with country
  selection, country search, and automatic country detection.
- Added international phone validation to staff and public booking.
- Added existing customer suggestions in staff quick booking.
- Added server-side duplicate customer protection for
  supported legacy phone formats.
- Reused the searchable service catalog in staff quick booking.
- Preserved technician qualification and approval requirements.
- Redesigned the appointment confirmation dialog for mobile.
- Standardized confirmation PNG export to 960 pixels wide.
- Prepared confirmation images before invoking native sharing.
- Added native Photos-saving workflow and separate PNG download.
- Corrected offscreen positioning during confirmation image export.

Validation:

- TypeScript and Git diff checks passed.
- Local staff appointment creation verified.
- Confirmation PNG rendering verified.
- All seven public booking regression checks passed.

Remaining verification:

- Native image sharing and Photos saving on iPhone and iPad.
- Public booking submission with international phone numbers.
- Additional historical phone formatting variations are not
  covered by the current duplicate matching logic.

No database schema changes or migrations required.

## SEO Optimization — Technical Foundation

- Added page-specific homepage and public booking metadata.
- Configured canonical URLs using the official production domain.
- Added Open Graph metadata for public pages.
- Added static robots.txt and sitemap.xml.
- Configured search indexing as opt-in for public marketing pages.
- Added BeautySalon JSON-LD structured data.
- Added visible business address and contact information.
- Corrected default Spanish and bilingual content language attributes.
- Improved location and service terminology on the homepage.

### Indexing Policy

The homepage and public booking page are indexable.

Internal application pages, legal documents and unreleased Rewards
pages inherit noindex directives. Authentication remains independent
of search indexing controls.

Before launching new public marketing pages, explicitly enable
indexing, configure canonical URLs and update the sitemap.

Review Rewards search indexing when the program officially launches.

### Verification

- TypeScript and production build passed.
- Archived legal document fingerprints verified.
- Local HTTP responses and indexing directives verified.
- BeautySalon JSON-LD successfully parsed.
- Robots.txt and sitemap.xml verified.
- Unauthenticated Staff and Admin redirects verified.

### Limitations

- Google rankings and rich results are not guaranteed.
- Google Search Console verification and sitemap submission remain pending.
- Dedicated service pages and alternate English URLs remain pending.
- No appointment submissions were performed during SEO verification.

No new dependencies, database migrations or infrastructure subscriptions.

## SEO Optimization — Service Landing Pages

- Added six statically generated Spanish service landing pages.
- Centralized service content in src/lib/seo/service-pages.ts.
- Added unique titles, descriptions, canonical URLs and Open Graph metadata.
- Reused existing WebP service images without runtime image transformations.
- Connected existing homepage service names to the corresponding pages.
- Preserved direct access to the existing booking flow.
- Added related service links without introducing a service directory.
- Generated the sitemap from the centralized service catalog.
- Established a 100 KB maximum budget per service image.

### Verification

- Seven automated service SEO tests passed.
- All six service pages were statically generated.
- Local service routes returned HTTP 200 and cache hits.
- Unknown service routes returned HTTP 404.
- Canonical URLs and indexing directives verified.
- Eight unique sitemap URLs verified.
- Homepage-to-service-to-booking navigation verified.

### Limitations

- English service landing pages remain pending.
- Service content should be reviewed when salon offerings change.
- Actual search performance requires Google Search Console measurements.
- No appointment submissions performed during SEO testing.

No new dependencies, database queries, migrations or infrastructure subscriptions.

## SEO Optimization — Bilingual Public Pages

TEFF provides dedicated Spanish and English public URLs.

### Public routes

- Spanish homepage: `/`
- English homepage: `/en`
- Spanish booking: `/book`
- English booking: `/en/book`
- Spanish services: `/servicios/[slug]`
- English services: `/en/services/[slug]`

### Architecture

- Both homepages share the same presentation component.
- Both booking routes share the original booking implementation.
- All twelve service landing pages share one server component.
- Service landing pages are statically generated.
- Existing lightweight WebP images are reused.
- Public URLs determine the displayed language.
- Language preferences remain available to shared legal and Rewards pages.
- No automatic language redirects are applied.
- Canonical URLs and reciprocal hreflang metadata identify translations.
- Spanish is the default language.
- The sitemap automatically includes all sixteen public URLs.
- Internal and unreleased pages remain excluded from indexing.

### Verification

- Fifteen automated SEO tests passed.
- All sixteen public URLs and reciprocal language metadata verified.
- All twelve service layouts verified at 390 x 844 pixels.
- English booking verified through final appointment review.
- Original booking implementation preserved.
- TypeScript, production build and archived legal verification passed.
- No reservations submitted during testing.

### Limitations and maintenance

- The shared root document defaults to Spanish before hydration.
- English server-rendered main content uses the English language attribute.
- Each service translation must have a matching Spanish service.
- Search visibility and rankings require post-deployment measurement.
- No new dependencies, database migrations or infrastructure subscriptions.

## SEO Optimization — Brand and Local Business Enhancements

- Added a 1200 × 630 static Open Graph image for social sharing.
- Optimized the social sharing image to approximately 177 KB.
- Added explicit Open Graph images to both homepages and booking pages.
- Preserved individual service-page sharing images.
- Replaced the default Next.js favicon with the official TEFF emblem.
- Included four favicon sizes: 16, 32, 48 and 96 pixels.
- Added descriptive Spanish and English homepage H1 headings while preserving the existing visual design.

### Local Business Structured Data

- Added verified geographic coordinates.
- Added the official Google Maps listing link.
- Added an original TEFF nail art photograph.
- Added the relative price range ($$).
- Added regular business opening hours:
  - Monday–Saturday: 10:00–18:30.
  - Sunday: 11:00–17:00.
- Holiday hours are managed separately through Google Business Profile.
- Published business hours do not modify appointment scheduling rules.

### Verification and Performance

- All 15 SEO automated tests passed.
- Production build and TypeScript validation passed.
- Spanish and English homepage layouts verified.
- Direct booking navigation preserved.
- Sitemap remains at 16 public URLs.
- No new dependencies, database migrations or additional database queries.
- No additional infrastructure subscriptions.

### Limitations

- Social platforms may temporarily retain previously cached previews.
- Actual WhatsApp and Instagram previews require post-deployment verification.
- The social sharing image uses an AI-assisted composition based on an original TEFF photograph.
- Search ranking improvements require ongoing measurement.

## Marketing Analytics and Booking Attribution

The owner-only Marketing dashboard is available at `/admin/marketing`.

### Features

- Online, internal and historical booking distribution.
- Acquisition channels including Google Search, Google Maps,
  Instagram, WhatsApp, QR codes and other referrals.
- Current and previous period comparisons.
- Reservations with completed services, attributed sales,
  net revenue after refunds and average ticket.
- Daily, weekly, monthly, yearly and custom date filters.
- Medellín timezone reporting.

### Privacy and Authorization

- Attribution retains only the first identifiable channel during
  the current application session.
- No additional tracking cookies, browser storage, analytics
  scripts or third-party tracking services.
- Raw referral URLs and campaign parameters are not persisted.
- A short bilingual disclosure appears before booking confirmation.
- The privacy policy includes a versioned attribution supplement.
- The API accepts attribution only with a valid acquisition
  channel and the expected authorization version.
- Missing or invalid attribution never prevents a reservation.
- Historical reservations are not assigned retrospective
  attribution or authorization.
- Legal review is recommended before production activation.

### Database and Performance

- Nullable acquisition channel and authorization version fields.
- Index on Booking.createdAt for reporting.
- Attribution is saved in the existing booking transaction.
- Marketing reports use one scoped analytics query.
- No additional booking API requests, dependencies or
  infrastructure subscriptions.

### Reporting Limitations

- Attribution is estimated from recognized campaign links
  and browser referrals.
- Untagged links or full page reloads may result in unknown attribution.
- Revenue is associated with booking creation cohorts rather
  than sales transaction dates.
- Sales with ambiguous booking ownership are excluded.
- Website visitor-to-booking conversion rates require a separate
  visitor denominator.
- Attribution does not establish whether a search visit was organic
  or paid.
- No historical customer acquisition channels are inferred.

### Verification

- 51 targeted automated tests passed.
- TypeScript validation passed.
- Local PostgreSQL migrations applied successfully.
- Google Maps and Instagram attribution verified end-to-end.
- Instagram authorization version verified in the database.
- Spanish and English booking disclosures verified.
- Existing legal document fingerprints preserved.
- Desktop and mobile Marketing dashboard verified.
- Local synthetic test reservations only.

## TEFF Rewards — Enrollment Attribution

- Automatically classifies new member enrollment sources.
- Supports reception, NFC cards, QR codes, Instagram,
  WhatsApp, Google, website, hotels, Airbnb and referrals.
- Displays source counts and percentages in OWNER analytics.
- Records attribution only with optional customer authorization.
- Preserves original enrollment attribution during subsequent logins.
- Existing members remain unattributed.
- January membership goals count all new registrations,
  regardless of source.
- No additional cron jobs, external APIs or tracking cookies.

### Verification

- Prisma Client generation passed.
- TypeScript validation passed.
- All 18 targeted attribution tests passed.

## Future Enhancements

These are potential improvements, not claims of implemented functionality:

- Expanded Receptionist Daily Dashboard
- More advanced cash reconciliation and financial analytics
- Customer retention and rebooking tools
- Further inventory reporting and cost analysis
- Additional WhatsApp automation after configuration and delivery verification
- Additional payroll and reporting exports
- Improved operational documentation and automated testing
- Apple Wallet automatic membership pass updates via APNs.
- Apple Wallet signed pass delivery and native device verification
- Google Wallet loyalty cards and automatic updates
- Customer-facing Wallet enrollment and pass management

## Maintenance Principles

- Protect Production data.
- Use isolated Development environments for testing.
- Preserve historical financial snapshots.
- Apply authorization checks on the server.
- Avoid changing business logic during styling-only refactors.
- Keep customer and staff information private.
- Verify deployed workflows before closing a release.

---

**TEFF Beauty Salon**
El Poblado, Medellín, Colombia
https://teffbeauty.com

Internal project documentation. Not a public API specification.

### Weekly salary deductions

Apply the weekly salary deductions migration before deploying the payroll routes.
Existing employees remain unchanged until the owner activates **Configurar salud y pensión**
in the current Bogotá payroll week. Enter the weekly transport allowance already
included in gross salary. Check the breakdown before confirming. Each contribution
is 4% of basic salary, rounded independently to whole COP. Bonuses are separate.
Do not enter these contributions again as manual adjustments.

The plan carries forward. Review rounding at month end. Before changing salary
or allowance, schedule a new effective Monday plan and update the employee gross
together. The activation form only creates the initial plan. Reviewed and paid
entries retain their stored breakdown.
