# Version 4 commerce setup

1. Create a Supabase project and run
   `supabase/migrations/202607250001_version_4_orders.sql` in its SQL editor.
   Confirm both `paid-stl` and `order-previews` are private buckets.
2. Copy `.env.example` to `.env.local` and add the Supabase project URL, anon
   key, and server-only service-role key. Physical quote submission requires
   `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; it does not
   require Stripe or Resend.
3. In Stripe Test Mode, create a one-time USD $9.99 product price. Set its Price
   ID as `STRIPE_STL_PRICE_ID` and add the test secret key.
4. For local Stripe CLI forwarding, use the exact endpoint
   `http://localhost:3000/api/stripe/webhook`. On a deployment, use the same
   route `/api/stripe/webhook` on the deployed origin. Subscribe to
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   and `checkout.session.async_payment_failed`. Add its signing secret. A
   Stripe CLI local-forwarding signing secret and a deployed endpoint signing
   secret are different values; use the one belonging to the endpoint being
   tested.
5. Verify a sending domain in Resend, then add the API key, from address, and
   admin order address.
6. Set `APP_BASE_URL` to the exact deployed HTTPS origin before deployment.

STL checkout requires `NEXT_PUBLIC_SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, a Test Mode `STRIPE_SECRET_KEY`,
`STRIPE_STL_PRICE_ID`, and a valid `APP_BASE_URL`. Verified fulfillment also
requires `STRIPE_WEBHOOK_SECRET` and the private `paid-stl` bucket created by
the migration. Resend variables (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and
`ADMIN_ORDER_EMAIL`) are optional for both flows: database/payment fulfillment
continues when email is unavailable, and the order records that status.

Checkout remains disabled when required variables are absent. Do not switch to
Stripe Live Mode until webhook delivery, tax, business, support, and deployment
configuration have been reviewed separately.
