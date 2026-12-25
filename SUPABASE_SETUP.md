# Connect Crisply to Supabase

The app works in two modes:

- **Offline demo mode** (default, `.env` empty): everything is stored on the device, with demo accounts.
- **Cloud mode** (`.env` filled in): real accounts, a shared database and live order updates between customers and laundries.

## Partner pilot upgrade

For an existing database with schema, admin and payments installed, apply [pilot.sql](supabase/pilot.sql) in the Supabase SQL editor **before releasing the new clients**. A fresh [setup.sql](supabase/setup.sql) already includes it. Reapply pilot.sql last if reinstalling the individual scripts. The base schema alone reinstalls older order functions. Coordinate the partner and customer app update so both can complete the new steps.

The new workflow applies to new orders placed with a partner-owned laundry in cloud mode. Existing orders and simulated laundries keep their prior dispatch and payment paths. Use a staging project and Stripe test mode for rehearsal. Do not take live payments for simulated laundries.

### Rehearsal with separate customer, partner and admin accounts

1. In the partner store profile, enter the agreed service rules and ZIP codes. Blank ZIP coverage accepts every ZIP. Set opening hours and turnaround. The same-day limit starts at zero. If enabled, the cutoff applies to the **end** of the pickup window in store-local hours. Pending payment holds reserve capacity until cancellation or expiry.
2. Book a weight-based order from a customer account. Check a ZIP outside the service area and a pickup after the cutoff. Confirm a valid booking. Print or write the order number on each bag.
3. Accept from the partner dashboard. In Admin → Orders → Needs a driver, confirm availability directly with a driver and enter their details. Partner staff can dispatch too. Assignment does not send an offer to a driver device.
4. Record the collection code and bag count. Partner staff must verify both again at receipt before weighing. Test an incorrect count. Stop and contact support if any bag is missing.
5. Save the actual weight. If the total increases, open the customer notification and review the new total. Until approval the estimate stays in place and cleaning is blocked. A disputed price can be reported from the order. Coordinate a resolution with support before continuing.
6. Start cleaning and mark ready. Assign the return driver. Check the order code and count again when releasing and delivering the bags. For cash orders, confirm collection of the exact amount.
7. Confirm receipt from the customer account, then review. Check the earnings estimate and record both driver amounts in Admin → Order → Driver pay. The latest amounts are used for contribution, with corrections retained. This does not send payouts. The existing 15% commission applies to laundry and express charges. Verify the rate before launch.

### Scope and verification

Each handoff records a time and role. Order codes identify the order and are visible to staff. Physical tag checks and driver availability are manual. There is no driver login, GPS tracking, photo capture, QR scanner or automatic transfer in this workflow. The pilot uses in-app notifications.

Run `npm test` for local database and simulated payment checks, including ten synthetic pilot orders. Run `npx tsc --noEmit` and `npx expo lint --no-cache` for the client. These checks do not exercise a live provider or physical devices.

---

## 1. Create a Supabase project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and click **New project**.
2. Name it (for example `crisply`) and choose a strong database password. Save that password somewhere safe; the app never needs it.
3. **Region:** pick **East US (North Virginia)** or another US region, since you are launching in the United States.
4. Click **Create new project** and wait until it says the project is ready.

> Use a new, empty project for Crisply rather than one that already holds another app's tables.

## 2. Create the database (copy and paste the SQL)

1. In the project, open **SQL Editor** in the left sidebar, then **New query**.
2. Open [`supabase/setup.sql`](supabase/setup.sql) from this project, select everything, copy it, and paste it into the editor.
3. Click **Run**. You should see **Success. No rows returned.**

This creates:

- **11 tables:** laundries, services, profiles, addresses, payment methods, orders, reviews, review reports, notifications, promos and tax rates.
- **Security rules:** each user can only see and change their own data.
- **Server functions:** placing orders, pricing, status changes, weigh-ins, ratings, referrals and account deletion.
- **Demo data:** 8 sample Brooklyn laundries with 138 services and 39 reviews, so the app is not empty on day one.

It is safe to run the file again later: existing data is kept.

`supabase/setup.sql` is `supabase/schema.sql` plus `supabase/seed.sql` combined. If you only want the structure without the sample laundries, run `schema.sql` instead.

## 3. Let people sign up without a verification code

By default Supabase emails a confirmation link before a new account can log in. To let anyone create an account and start straight away:

1. Go to **Authentication**, then **Sign In / Providers**, then **Email**. On older dashboards this is **Authentication > Providers > Email**.
2. Make sure **Enable email provider** is on.
3. Turn **Confirm email** **off**.
4. Click **Save**.

Also check **Authentication > Sign In / Providers > Allow new users to sign up** is on. Optionally, set **Minimum password length** to 8 to match the app.

If you leave Confirm email on, sign-up still works, but the app tells the person to open the link in their email before logging in.

## 4. Copy your two credentials into `.env`

1. In the Supabase dashboard, click **Connect** at the top of the project page. The keys are also under **Project Settings > API Keys**.
2. Copy:
   - **Project URL**, which looks like `https://abcdefghijklmnop.supabase.co`
   - **Publishable key**, which starts with `sb_publishable_...` (the older **anon public** key also works)
3. Open the `.env` file in the project root and paste them after the `=` signs:

```
EXPO_PUBLIC_SUPABASE_URL=https://abcdefghijklmnop.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxxxxxxxxxxxxxxxxxxxxx
```

4. Restart the app with a clean cache so Expo picks up the new values:

```
npx expo start -c
```

> **Never** put the **secret** key or the **service_role** key in `.env`. Everything in `.env` is built into the app and can be read by anyone who installs it. The publishable key is designed to be public: the database's security rules are what protect the data.

`.env` is listed in `.gitignore`, so it will not be committed. `.env.example` shows the format.

## 5. Check it works

1. In the app, tap **Create an account** and sign up.
2. In Supabase, **Authentication > Users** shows the new user, and **Table Editor > profiles** shows their profile row.
3. Add an address and a card in the app, then book a pickup from any laundry. The order appears in **Table Editor > orders**.
4. Orders at the 8 demo laundries move through every stage by themselves, about 2.5 minutes end to end, so you can watch live tracking.
5. To test the laundry side, sign out and tap **Become a partner** on the welcome screen. Register a laundry, then order from it with a customer account on another phone or browser. The partner sees the order arrive live and moves it through pickup, weigh-in and delivery.

You can also check the database itself at any time without Supabase. This runs the full setup on a local copy of Postgres and checks 58 security and business rules:

```
npm run test:db
```

## Super admin

The super admin dashboard (overview, orders, laundries, users, review moderation, promo codes) comes from [`supabase/admin.sql`](supabase/admin.sql). New installs get it automatically through `setup.sql`.

**If you ran `setup.sql` before the admin was added**, open **SQL Editor → New query**, paste all of `supabase/admin.sql`, and press **Run**. It is safe to run again.

- Who is an admin is decided only by the `app_admins` table, never by the app. `admin@crisply.com` is already in it.
- To add another admin, run `insert into public.app_admins (email) values ('person@yourcompany.com');` and then have them sign up. If they already have an account, run `admin.sql` again.
- Admins log in on the normal log-in screen and land on the admin dashboard.
- Suspending an account from the dashboard blocks that person from logging in. A suspended partner's laundry is hidden from customers, and suspended accounts and laundries cannot receive new orders.

## Payments

Online payments (Stripe) and cash on delivery come from [`supabase/payments.sql`](supabase/payments.sql) plus the `stripe` Edge Function. New installs get the SQL through `setup.sql`. If you ran `setup.sql` before payments were added, run `supabase/payments.sql` once in the SQL Editor. Then follow **[PAYMENTS.md](PAYMENTS.md)** to deploy the function and connect Stripe.

## How the data is protected

- **Row level security is on for every table.** A customer can only read their own profile, addresses, cards, orders and notifications. A laundry can only read orders placed with it.
- **Prices are calculated on the server.** The app sends only "which service, how many". The database looks up the real prices, fees, promo and tax, so a modified app cannot change what an order costs.
- **Money and status changes only happen in server functions.** That covers credit, promo use, order status, weight, ratings and payouts. Users cannot edit those columns directly.
- **No card numbers are stored.** Online payments happen on Stripe's page; the app only keeps a label such as "Visa •••• 4242". The Stripe secret key is stored encrypted in Supabase Vault and only the payment function can read it. See PAYMENTS.md.
- **Account deletion** (required by Apple and Google) removes the sign-in and personal data. Past orders are kept only as anonymous records.

## Removing the demo laundries before launch

The 8 sample laundries have no owner. When you are ready for real partners only, run this in the SQL Editor:

```sql
delete from public.laundries where owner_id is null;
```

## Troubleshooting

| What you see in the app | Fix |
| --- | --- |
| "The database is not set up yet…" | Run `supabase/setup.sql` in the SQL Editor (step 2). |
| "Your account was created, but this Supabase project still requires email confirmation…" | Turn off **Confirm email** (step 3), or open the link in the email. |
| "Cannot reach the server…" | Check the Project URL in `.env` and your internet connection. If the project is paused (free projects pause after a week without activity), restore it in the dashboard. |
| "Your profile could not be found…" | The account was created before `setup.sql` was run. Delete that user in **Authentication > Users** and sign up again. |
| App still shows demo accounts | `.env` values were not picked up. Make sure both lines are filled in, then restart with `npx expo start -c`. |
| "Invalid API key" | You copied the wrong key. Use the **Publishable** (or **anon public**) key, not the secret one. |

## Driver release

For an existing pilot database, run **drivers.sql and then pilot.sql together in one transaction**. Fresh installs use setup.sql, which includes both. Use the same release of each script. Driver and dispatch workspaces require cloud mode.

1. A customer can apply from Account → Drive with Crisply. New applicants can use the driver signup link on Welcome. Review vehicle documents from Admin → More → Dispatch. Check original documents and identity directly before approval. Only pending applications expose uploaded documents for review. Private files are stored in driver-docs and route-proof. Use the Storage dashboard to purge superseded applications, abandoned uploads and photos after the agreed retention period.
2. Set pickup and return base fees in Dispatch → Rates. A zero fee leaves that leg on manual dispatch. Rates apply to newly confirmed and newly ready partner orders. Driver availability lasts four hours. Available drivers in the pickup ZIP see the fee, time and neighborhood. Offers refresh on the foreground trips screen. If no driver accepts, use manual dispatch on the order. A courier may pass or return an assignment before collecting bags.
3. Show the order QR on the customer or partner screen. Keep the order number on every bag as a fallback. Laundry receipt ends the first trip. Release, the delivery photo and confirmation finish the second. Foreground GPS requires driver consent. Closing the trip clears the stored position. The tracking view hides positions older than 90 seconds.
4. Dispatch → Payouts includes both legs, customer tips and partner amounts. Statements can be shared from earnings. Driver pay posts on each completed leg, and partner earnings post on confirmed receipt. Record external settlements with their transfer reference. Never mark a pending transfer paid.

### Optional automatic settlements

The VPS timer runs Monday at 09:00 UTC. It skips runs until a provider is configured. To activate it after an agreement, supply the following in a root-only /etc/crisply/settlements.env file. Never put these values in the app's public variables.

- PAYOUTS_ENABLED=yes
- SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for this database
- PAYOUTS_URL and PAYOUTS_TOKEN for a compatible HTTPS transfer gateway

Provision a verified provider account identifier and recipient profile UUID in public.route_destinations and explicitly set enabled=true only after verification. Jobs require confirmed customer receipt, seven days since accrual, collected payment and no active issue, refund or dispute. Review cash reconciliation before enabling a recipient. Keep new destinations disabled during testing.

The gateway must honor a permanent Idempotency-Key equal to the payable UUID, authenticate using the bearer token and accept a POST body containing id, account, cents and currency (USD). Return these exact fields with status paid and the provider reference **only** on confirmed settlement. Pending, timed out or inconsistent responses stay queued with the same ID, amount and destination. Reconcile queued jobs with the provider before any manual intervention. The ledger locks queued jobs against manual settlement. Test the adapter locally with node --test supabase/tests/settlements.test.mjs.
