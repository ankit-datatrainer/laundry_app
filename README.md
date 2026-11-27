# Crisply — laundry pickup & delivery marketplace

A two-sided laundry marketplace for iOS and Android built with Expo (SDK 58), React Native 0.88 and Expo Router. Customers book pickup and delivery from local laundries; laundries register, list services and fulfil orders.

> **Status:** complete app with a Supabase backend (accounts, database, security rules, server-side pricing and live updates). With `.env` empty it runs in **offline demo mode** on the device. Card payments are not connected yet. See [Connect the database](#connect-the-database), [What is simulated](#what-is-simulated) and [Before you launch](#before-you-launch).

## Run it

```bash
npm install
npx expo start
```

- **Expo Go:** scan the QR code. Expo Go must support SDK 58; if the store version of Expo Go is older than this project's SDK, use a development build instead (`npx expo run:android` / `npx expo run:ios`, or `eas build --profile development`).
- **Web preview:** `npx expo start --web`
- **Checks:** `npx tsc --noEmit`, `npx expo lint`, `npx expo-doctor`, `npm test` (database rules and the payment server, on a local Postgres)

## Connect the database

1. Create a Supabase project and run [`supabase/setup.sql`](supabase/setup.sql) in its SQL Editor.
2. Turn off **Confirm email** so people can sign up without a verification code.
3. Paste your Project URL and publishable key into `.env`, then run `npx expo start -c`.

Full step-by-step instructions are in **[SUPABASE_SETUP.md](SUPABASE_SETUP.md)**.

## Payments

Stripe online payments (cards, Apple Pay, Google Pay, Cash App Pay, Amazon Pay, Link) and cash on delivery, all switched on and off by the super admin in **Admin > Payments**. Setup takes three steps: run `supabase/payments.sql`, deploy the `stripe` Edge Function, paste the Stripe secret key in the admin. Full guide and test cards: **[PAYMENTS.md](PAYMENTS.md)**.

## Deploy the web version

On a VPS with Node 22.13+, pm2 and nginx: clone the repo, add `.env`, then run `bash deploy/deploy.sh`. It builds the site and runs it under pm2 as `crisply-web` on port 3060. Full steps, nginx and HTTPS are in **[DEPLOY.md](DEPLOY.md)**.

## Demo accounts (offline mode)

When `.env` is empty, the log-in screen shows **Customer demo** and **Laundry partner demo**, or sign in with:

| Role | Email | Password |
| --- | --- | --- |
| Customer | `demo@crisply.app` | `Fresh2026!` |
| Laundry partner (Fold & Feather) | `partner@crisply.app` | `Fresh2026!` |

Try the full loop: as the customer, order from **Fold & Feather**; sign out; open the partner demo; accept the order, weigh it and move it through to delivered; sign back in as the customer to see the final receipt and leave a review.

Orders at every other laundry advance automatically (about 2.5 minutes end to end) so you can watch live tracking. Promo codes: `FRESH20`, `FREEDROP`, `CRISP5`. Reset everything from **Settings → Reset demo data**.

## What is in the app

**Customers**
- Onboarding, email sign-up/sign-in, optional invite code
- Home with address switcher, live order banner, service categories, featured and nearby laundries, filters
- Search with category, sort, eco and open-now filters
- Laundry page: services by category, bag-based weight estimator, hours, reviews with report/hide
- Basket with minimum-order progress, checkout with speed, pickup and delivery windows, care preferences, tip, promo and credit, payment method, full price breakdown
- Live order tracking: status timeline, driver card with call/text, stylised map, weigh-in and final price, receipt
- Cancel (free before dispatch), report an issue (garment protection claim), rate and tip after delivery, reorder
- Saved laundries, notifications inbox, addresses, cards, care preferences, referrals
- Onboarding carousel (hero, three feature slides, create account or log in)
- Light, dark and match-device themes, styled after the brand reference: icy blue, white cards, black actions, sky and orange accents

**Laundry partners**
- 5-step registration: owner, business, services and pricing, operations, agreement
- Today dashboard: accept/pause toggle, new requests, pipeline, payout today, 7-day chart
- Orders by stage, order detail with weigh-in, care instructions, payout breakdown
- Services and prices, opening hours, store profile and delivery settings
- Earnings (7/30 days), reviews with replies

**Store compliance built in**
- In-app account deletion for both roles (Apple 5.1.1(v), Google Play account deletion policy) plus a web deletion URL placeholder
- Privacy Policy, Terms, Garment Protection, Community Guidelines, Partner Agreement screens (templates: have counsel review)
- Reviews are user-generated content: report + hide, guidelines acceptance before posting
- No third-party login, so Sign in with Apple is not required (4.8); payments are for physical services, so no in-app purchase (3.1.3(e), Play Payments policy)
- No device permissions requested; iOS privacy manifest reasons and `ITSAppUsesNonExemptEncryption` set in `app.json`
- Separate, unchecked marketing-SMS opt-in; 18+ and terms consent at sign-up
- Accessibility: labels and roles on controls, 44pt+ touch targets, Dynamic Type support, contrast-checked palettes

## What is simulated

| Area | In this build | For production |
| --- | --- | --- |
| Backend | **Built:** Supabase (Postgres) with row-level security and server functions (`supabase/`, `src/lib/cloud.ts`). Offline demo mode when `.env` is empty | Your own Supabase project (see SUPABASE_SETUP.md) |
| Auth | **Built:** Supabase email + password, no verification code (configurable) | Add password-reset emails (custom SMTP) before launch |
| Payments | **Built:** Stripe Checkout (cards, Apple Pay, Google Pay, Cash App Pay, Amazon Pay, Link) with a hold at booking and the final amount captured after weigh-in, plus cash on delivery and admin refunds. Set up in Admin > Payments; see PAYMENTS.md. Test cards remain for the offline demo | Live Stripe key; Stripe Connect if laundries should be paid out automatically |
| Order progress | Real laundries move orders themselves (live to the customer via Supabase Realtime). Demo laundries advance automatically via a server function | Push notifications |
| Map and ETA | Illustration driven by order status (`TrackingMap`) | `react-native-maps` + driver GPS |
| Laundries, reviews, drivers | 8 fictional demo laundries (`src/data/seed.ts`, loaded by `supabase/seed.sql`); drivers are sample names | Real partners and a driver app or courier API |
| Sales tax | Placeholder state table in `src/config/brand.ts` | Tax engine such as Stripe Tax |
| Notifications | In-app inbox only | `expo-notifications` push (needs a development build) |

## Project structure

```
src/
  app/                 Expo Router screens
    (tabs)/            Customer tabs: home, orders, saved, account
    (partner)/         Partner tabs: dashboard, jobs, menu, earnings, store
    laundry/[id]  basket  checkout  order/[id]  rate/[id]  search
    job/[id]  service-form  store-profile  store-hours  store-reviews  partner-signup
    addresses  address-form  payments  care-preferences  settings  notifications
    help  legal/[doc]  delete-account  invite  edit-profile
    welcome  sign-in  sign-up
  components/          Design system (ui.tsx), overlays, domain cards, map, cover art
  config/brand.ts      App name, support emails, fees, commission, protection caps, promos
  data/seed.ts         Demo laundries, users, orders
  lib/                 Types, formatting, pricing and scheduling logic
  store/               App state and all business actions
  theme/               Colors (light/dark), typography, spacing
  lib/supabase.ts      Supabase client (reads .env)
  lib/cloud.ts         Database reads, writes, realtime, row mapping
supabase/
  schema.sql           Tables, security rules, server functions
  admin.sql            Super admin role and admin functions
  payments.sql         Payments: Stripe holds and captures, cash, settings (see PAYMENTS.md)
  functions/stripe/    Payment server (Supabase Edge Function): Stripe Checkout, capture, refunds, webhook
  seed.sql             Demo laundries (generated)
  setup.sql            schema + admin + payments + seed in one file: paste this into Supabase
  tests/db.test.cjs    Database rules on a local Postgres (npm run test:db)
  tests/stripe-function.test.mjs   Payment server end to end with a simulated Stripe (npm run test:payments)
scripts/generate-icons.mjs        Regenerates app icons (npm run icons)
scripts/build-supabase-sql.mjs    Regenerates seed.sql and setup.sql (npm run db:build)
```

## Before you launch

1. **Name and trademark.** "Crisply" is a placeholder. Clear the name, then change it in `src/config/brand.ts` and `app.json` (name, slug, scheme, bundle id `app.crisply.mobile`).
2. **Database and payments.** Connect Supabase (SUPABASE_SETUP.md) and remove the demo laundries. Add a payment processor (Stripe PaymentSheet + Connect) before charging anyone; the card form today stores only brand and last 4 digits and charges nothing.
3. **Legal.** Have a lawyer review every document in `src/app/legal/[doc].tsx`; host the Privacy Policy and the account-deletion page on your website and enter both URLs in App Store Connect and Play Console.
4. **Review moderation.** Reports are saved in the `review_reports` table; you need someone to check them daily (24-hour response) to satisfy Apple 1.2 and Google's UGC policy.
5. **Store accounts and builds.** Apple Developer and Google Play accounts, EAS build (`eas build`), screenshots, privacy nutrition labels and Data safety form. New personal Play accounts need a closed test with 12 testers for 14 days. Give reviewers both demo logins.
6. **Tax and insurance.** Confirm sales-tax treatment per state and marketplace-facilitator duties; arrange cover for the garment protection promise.
