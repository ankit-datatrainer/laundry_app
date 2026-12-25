# Payments (Stripe and cash)

Customers can pay online with Stripe (credit and debit cards, Apple Pay, Google Pay, Cash App Pay, Amazon Pay and Link) or in cash at delivery. The super admin controls everything from **Admin > Payments**: the Stripe connection, which methods show at checkout, cash on delivery and its limit, and test cards.

## How money moves

| Step | Online (Stripe) | Cash |
| --- | --- | --- |
| Checkout | The order is saved as **Waiting for payment** and the customer pays on Stripe's secure page. Stripe places a **hold** for the estimate; nothing is charged yet. | The order goes straight to the laundry. |
| Laundry sees the order | Only after the hold is in place. | Straight away. |
| Price is final | After the laundry **weighs** a wash-and-fold order, or **confirms** an itemised order, the server captures the final amount and releases the rest of the hold. For new partner orders with the pilot migration, a higher total stays pending until the customer approves it. After approval the difference is charged to the same card or wallet. If that charge fails, the customer sees **Balance due** and pays it in the app. | The driver collects the final total at delivery. The partner app asks the driver to confirm the cash before marking the order delivered. |
| Cancelled before pickup | The hold is released. The customer pays nothing. | Nothing is due. |
| Tip after delivery | Charged to the same card or wallet. | Given in cash (the in-app tip is hidden). |
| Refunds | Admins refund any amount to the card from the order page. A refund is never charged back later. | Handled outside the app. |
| Unpaid orders | Cancelled automatically when the Stripe page expires (about an hour). Credit and promo codes are given back. | – |

Holds on cards last about 7 days. If one runs out before the laundry weighs the order, the server charges the final amount to the card or wallet saved at checkout instead.

Prices are always calculated by the database, never by the app. Card numbers never touch Crisply: customers pay on Stripe's page. The Stripe secret key is stored encrypted in Supabase Vault and only the payment function can read it.

## What you need to do once

### 1. Update the database

Supabase dashboard > **SQL Editor** > **New query**. Paste all of [`supabase/payments.sql`](supabase/payments.sql) and press **Run**. It is safe to run again. (A new project gets it automatically from `supabase/setup.sql`.)

### 2. Deploy the payment function

The payment server is a Supabase Edge Function called `stripe` ([`supabase/functions/stripe/index.ts`](supabase/functions/stripe/index.ts)). On your computer, in the project folder:

```powershell
npx supabase@latest login
```

```powershell
npx supabase@latest functions deploy stripe --no-verify-jwt --project-ref tyoplfezwqbmlhrngdvx
```

`--no-verify-jwt` lets Stripe call the webhook; the function checks Stripe's signature, and checks the customer's login for everything else. Run the deploy command again whenever `supabase/functions/stripe/index.ts` changes.

<details>
<summary>No terminal? Deploy from the Supabase dashboard instead</summary>

Edge Functions > **Deploy a new function** > **Via Editor**. Name it `stripe`, replace the sample code with everything in `supabase/functions/stripe/index.ts`, and press **Deploy**. Then open the function's **Details** and turn **Enforce JWT verification** off.
</details>

### 3. Set up Stripe

1. Create an account at [dashboard.stripe.com](https://dashboard.stripe.com) (or use your existing one).
2. **Settings > Payment methods**: make sure Cards, Apple Pay, Google Pay, Cash App Pay, Amazon Pay and Link are on. Cash App Pay and Amazon Pay are for US businesses charging in US dollars.
3. **Settings > Branding**: add the Crisply logo and colours, so Stripe's page looks like your app.
4. **Settings > Customer emails**: turn on **Successful payments** and **Refunds**, so customers get Stripe receipts.

### 4. Connect Stripe in the app

1. Log in as the super admin (`admin@crisply.com`) and open **More > Payments**.
2. In Stripe, open **Developers > API keys** and copy the **Secret key**. Start with the **test** key (`sk_test_...`).
3. Paste it, check the website address (`https://crisply.nabulsi.tech`), and press **Connect Stripe**.

Crisply then creates the Stripe webhook and saves your payment-method choices in Stripe for you. The first connection switches **Online payment** on and **Test cards** off. Choose which methods to show, turn cash on or off and set its limit, then press **Save changes**.

## Testing (test mode)

With a `sk_test_` key no real money moves. On Stripe's page use:

| Card | Result |
| --- | --- |
| `4242 4242 4242 4242` | Succeeds |
| `4000 0025 0000 3155` | Asks for 3D Secure, then succeeds |
| `4000 0000 0000 0002` | Declined |

Any future expiry date, any 3-digit CVC and any ZIP code work. Cash App Pay and Amazon Pay show a Stripe test page where you choose to approve or fail the payment. Google Pay shows in Chrome and Apple Pay in Safari when the browser has a card saved; in test mode they are not charged.

A full test, about 10 minutes:

1. As a customer, book from any laundry, choose **Pay online**, pay with `4242 4242 4242 4242`. You come back to the order: **Order placed**, payment **Hold placed**.
2. In Stripe > **Payments** you see the payment as **Uncaptured**.
3. As the laundry partner (or with a demo laundry, just wait), accept the order, dispatch a driver, verify pickup and laundry receipt, then save a weight. If the price increases, approve it from the customer account. The order shows **Paid** with the final amount, and Stripe shows it captured (plus a second small charge if it weighed more).
4. Book again and cancel before pickup: the hold is released (**Canceled** in Stripe).
5. As the admin, open a paid order and use **Refund to card**.
6. Book with **Cash on delivery** and walk it through to delivered.

## Going live

1. Finish **Activate your account** in Stripe (business details and bank account for payouts).
2. In Stripe, switch off **Test mode** and copy the live **Secret key** (`sk_live_...`).
3. In **Admin > Payments**, press **Replace key**, paste the live key, and connect. The badge changes to **Live**.
4. Make sure **Test cards** are off, then place one small real order and refund it.

## Fees

Stripe charges a fee for each successful payment; see [stripe.com/pricing](https://stripe.com/pricing). Releasing a hold costs nothing. Stripe keeps its fee when you refund, so the hold-then-capture flow saves money compared with charging up front and refunding the difference.

## If something is off

| What you see | Fix |
| --- | --- |
| Checkout only offers test cards | Run `supabase/payments.sql` (step 1), connect Stripe (step 4), and check **Online payment** is on in Admin > Payments. |
| "The stripe function has not been deployed" | Do step 2. |
| "Stripe did not accept this key" | Copy the **Secret** key again from Stripe > Developers > API keys (not the publishable key). |
| Webhook shows **Not set up** in Admin > Payments | Press **Check connection**. Payments still work without the webhook: the app checks Stripe directly when the customer comes back. |
| Customer paid but the order still says **Waiting for payment** | Open the order (it checks Stripe again), or press **Sync with Stripe** on the admin order page. |
| **Balance due** on an order | The top-up after weigh-in was declined. The customer sees **Pay** on the order; they can use another card. |
| A method does not show on Stripe's page | Check it is on in Admin > Payments and in Stripe > Settings > Payment methods. Apple Pay needs Safari or an iPhone; Google Pay needs Chrome or Android; Cash App Pay and Amazon Pay need US dollars. |

## For the iPhone and Android apps

Online payment opens Stripe's page in an in-app browser that closes by itself after paying. Add `EXPO_PUBLIC_SITE_URL=https://crisply.nabulsi.tech` to your EAS environment variables (and your local `.env`) so the apps know where Stripe sends customers back to.

## Files

- [`supabase/payments.sql`](supabase/payments.sql): tables, rules and server functions for payments.
- [`supabase/functions/stripe/index.ts`](supabase/functions/stripe/index.ts): the payment server (Stripe Checkout, capture, refunds, webhook).
- [`src/lib/payments.ts`](src/lib/payments.ts): how the app talks to it.
- Tests: `npm run test:db` (database rules) and `npm run test:payments` (the payment function end to end, against a simulated Stripe).
