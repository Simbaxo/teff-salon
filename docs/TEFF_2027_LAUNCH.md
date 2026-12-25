# TEFF Beauty Salon — January 2, 2027 release checklist

**Production cutover:** January 2, 2027, Colombia time (America/Bogota).
Schedule the controlled release before the salon opens. Do not activate the
catalog or Rewards early. No production deployment or database writes are needed
for pre-launch verification.

## Pre-launch evidence (December 25, 2026)

- Catalog and TEFF Experiences: reviewed in the isolated catalog database;
  all five Experiences use regular component prices, and seven synthetic
  checkout scenarios verified complimentary removal and commission policies.
- Core Rewards: production program verified DRAFT, approved financial terms
  and campaign legal versions verified. Legal document fingerprints passed.
- Targeted regression suite: 346 passing tests (including catalog, Experiences,
  redemption, Wallet security, notification templates and attributed line items).
- Local enrollment, card and legacy checkout runners: 10/10 each.
- Google Wallet: issuer 3388000000023259587, class
  3388000000023259587.teff_rewards approved; 23 local integration tests passed.
  Production credential names and non-secret issuer/enablement settings
  verified. Provider remains disabled. Apple Developer payment activation
  pending; Apple Wallet is not a launch prerequisite.
- WAIA: OTP and Rewards notification templates approved; existing webhook
  active. Local reminder, delivery, optional notification safety and receipt
  runners passed. No live marketing message was sent during final verification.
- Open verification: live enrollment/OTP, Google Wallet issuance and update,
  worker execution and production checkout smoke test after release. The full
  HTTP checkout regression runner used legacy checkout; attributed checkout
  component tests passed but the protected production flag was not verified.

## Launch controls

Set or review these **Production** variables only during the authorized cutover.
Existing secrets are retained, not rotated or copied into the repository.
Do not change unrelated checkout or integration switches.

| Variable | Launch value |
| --- | --- |
| TEFF_LOYALTY_AUTH_ENABLED | true (already set) |
| TEFF_LOYALTY_CHECKOUT_ENABLED | true |
| TEFF_LOYALTY_DELIVERY_MODE | waia (already set; OTP) |
| TEFF_LOYALTY_TERMS_VERSION | rewards-v1.1 (already set) |
| TEFF_LOYALTY_PRIVACY_VERSION | privacy-v1.2 (already set) |
| TEFF_LOYALTY_GOOGLE_WALLET_ENABLED | true |
| TEFF_LOYALTY_WALLET_SYNC_ENABLED | true |
| TEFF_LOYALTY_WALLET_RECONCILIATION_ENABLED | true |
| TEFF_LOYALTY_REMINDERS_ENABLED | true |
| TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED | true |
| TEFF_LOYALTY_WHATSAPP_SEND_ENABLED | true |
| TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE | waia |
| TEFF_LOYALTY_BIRTHDAY_CAMPAIGN_ENABLED | true (already set) |
| TEFF_LOYALTY_REFERRAL_CAMPAIGN_ENABLED | true (already set) |
| TEFF_LOYALTY_BIRTHDAY_WHATSAPP_ENABLED | false/unset (live birthday delivery deferred) |
| TEFF_LOYALTY_APPLE_WALLET_ENABLED | false/unset until Apple certificates and live verification |

Retain the configured authentication secret, cron secret, WAIA credentials,
Google Wallet service account and Wallet identity secret. Never print these.
Program remains DRAFT until the Owner explicitly launches it in the app.

## Launch day sequence

1. Confirm date in Colombia, clean branch, reviewed tests, intended current
   production deployment and database recovery availability. Review any changes
   to the production catalog since the audit. Do not reset production.
2. Merge the reviewed dependent changes into main only on January 2. The
   launch branch contains the Experiences and catalog commits; avoid merging
   an older branch over it. Stop and review any merge conflicts.
3. Run the catalog preflight with the approved production DATABASE_URL
   (the script verifies the endpoint). Do not print the connection URL:

   ```sh
   node scripts/update-catalog-2027.mjs --preview-production
   ```

   If baseline, technician assignments or any other checks fail, stop. Do not
   bypass guards. Review the changes against the approved menu.
4. Set production launch variables while the Rewards program is still DRAFT.
   Deploy the reviewed main revision to production, using the established
   Vercel deployment workflow. Confirm the build and production alias succeed.
5. Apply the approved catalog after the cutover time:

   ```sh
   node scripts/update-catalog-2027.mjs --apply-production
   node scripts/update-catalog-2027.mjs --preview-production
   ```

   Expect the verified transaction to complete, with 54 active services and 8
   active add-ons. Verify all five Experiences against the current catalog.
   Allow the short catalog cache to refresh. If anything fails, stop before
   launching Rewards.
6. In Admin → Rewards → Configuración, verify the launch controls and that
   the program is still DRAFT. Confirm the financial settings and the birthday
   and referral campaigns are unpaused. Confirm the Owner launch action only
   after the catalog and deployed checkout are verified.
7. Confirm ACTIVE status. Use an authorized owner-designated test account for
   real WhatsApp OTP and Wallet verification; do not send messages to customers
   merely for testing. Do not fabricate a paid production sale. Observe the
   first actual checkout and reconcile its payment, stamp and commission.
8. Verify the notification dashboard, WAIA receipts, scheduled worker
   execution, Google Wallet card synchronization, and booking in Spanish and
   English. Monitor the next financial reconciliation and compute usage.

## Scheduled tasks

The new schedule retains all previously configured non-Rewards jobs.

| Worker | UTC cron | Frequency |
| --- | --- | --- |
| loyalty-notifications | */10 * * * * | 10 minutes |
| loyalty-wallet-sync | */5 * * * * | 5 minutes |
| loyalty-wallet-reconciliation | */30 * * * * | 30 minutes |
| loyalty-reminders | 0 14 * * * | daily 9 a.m. Colombia |

Expected scheduled invocations for the whole app: 702/day (222 existing plus
480 restored; original restored schedule would be 894/day). Actual costs and
latency must be monitored. Google Wallet first issuance may require waiting
for the synchronization interval; OTP is immediate and independent.

## Operational policy and incident handling

- Birthday and referral benefits launch as approved; birthday WhatsApp delivery
  stays disabled. Keep both independent campaign pause controls.
- Reward marketing messages require explicit consent. Existing appointment
  WhatsApp and OTP are independent. Do not send bulk launch messages without
  a separate consent-aware plan.
- If a critical issue occurs, stop rollout and use Owner Rewards pause controls
  or independently disable affected workers and redeploy if necessary. Paused
  Rewards honors eligible existing issued rewards, not new enrollment or stamps.
- A Vercel code rollback does not undo database catalog changes. Do not revert
  catalog prices or restore a database without separately reviewing the effect
  on real sales, bookings and newly issued benefits.
- Apple Wallet remains disabled; digital web cards remain available on iPhone.
  Add Apple signing credentials, test native installation/updates, then activate
  separately after approval.
