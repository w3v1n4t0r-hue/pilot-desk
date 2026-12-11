# PilotDesk Billing Launch

PilotDesk billing is implemented but intentionally fail-closed until Stripe is connected and the explicit launch switch is enabled.

## Required Supabase Edge Function secrets

Set these in the PilotDesk Supabase project Edge Function secrets:

- `STRIPE_SECRET_KEY` — Live Stripe secret or restricted key for the Pilot-Desk account. Do not add sandbox credentials to production.
- `STRIPE_PRO_PRICE_ID` — recurring monthly price for PilotDesk Pro ($5/month target).
- `STRIPE_SCHOOL_PRICE_ID` — recurring monthly price for Flight School ($29/month target), if school checkout is enabled.
- `STRIPE_WEBHOOK_SECRET` — signing secret from the Stripe webhook endpoint.
- `PILOTDESK_SITE_URL` — optional; defaults to `https://www.pilot-desk.com`.
- `PILOTDESK_BILLING_ENABLED` — must equal `true` before checkout is offered.

Keep `PILOTDESK_BILLING_ENABLED` unset or false during setup. Production is live-only; run sandbox tests against a separate test integration, never by swapping production secrets.

## Current live Stripe setup (October 2026)

- Live Stripe account: **Pilot-Desk** (not Pilot-Desk sandbox).
- Live Pro product has a verified recurring **$5 USD/month** price.
- Set `STRIPE_PRO_PRICE_ID=price_1UOlFP0t3Muvn8bKKGHb2CtZ` in Supabase Edge Function secrets.
- Live Stripe webhook is registered at the endpoint below and has four subscription/checkout events enabled.
- Live Stripe customer portal is configured for invoice history, payment-method updates, and cancellation at period end.
- **Secrets must be entered in Supabase project Edge Function secrets by an authorized project operator**: the available Supabase integration does not expose a secret-management operation.
- Retrieve the live webhook's **signing secret** securely from Stripe; do not paste it in GitHub, client-side code, chat, or logs. If no longer visible, rotate the webhook secret in Stripe.
- Use a live-mode Stripe secret or restricted key with the necessary Stripe API scopes. Never reuse the sandbox key.
- **Keep `PILOTDESK_BILLING_ENABLED=false` while checking configuration and running the local fixtures**. The deployed checkout function now requires a live key, this exact live Pro price, a webhook-signing-secret-shaped value, and explicit opt-in; these checks do not prove the secret matches until an event is actually delivered.
- The webhook must process signed events successfully before launching, and `billing_subscriptions` must reflect active Pro status on the purchased account.

## Stripe webhook

Endpoint:

`https://hqqgcfiaxcrzyuhtkzqg.supabase.co/functions/v1/stripe-webhook`

Subscribe to:

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`

The endpoint verifies Stripe signatures before changing subscription state.

## Launch verification

1. With production checkout disabled, run `node qa/billing-smoke.mjs` and `node qa/billing-flow-tests.mjs`. The latter exercises signed synthetic events and local Stripe/database responses; it makes no real payments and does not prove the live signing secret works.
2. In Stripe's live Pilot-Desk account, verify the $5 USD monthly Pro price is active, the four events are enabled at the production destination, and the customer portal allows cancellation and returns to PilotDesk. Consult [Stripe's subscription webhooks guide](https://docs.stripe.com/billing/subscriptions/webhooks).
3. In the authorized Supabase dashboard, verify required secret **names** and set any missing values through its secret manager. Do not copy values into a PR, command output, or a message. The public checkout readiness response is only a boolean: false can mean the switch is off or another prerequisite is missing. Do not infer which one from the response.
4. Verify any sandbox checkout, webhook, and subscription lifecycle run in an isolated test integration with a separate database and its own test Stripe resources. The production handler intentionally rejects test keys, so a test card against this production endpoint is not a valid smoke test.
5. After the owner approves a controlled live verification, arrange a short launch window with rollback ready. Enable the switch only after checks 1–3. Verify the existing account sign-in and $5 monthly amount before the owner submits any authorized live test purchase. Confirm the real signed event reached Supabase, the verified account becomes Pro, the portal opens, and cancellation state is reflected as intended. Disable checkout and investigate if any step fails. Do not start promoting Pro until this passes.
6. Recheck the status from a fresh visitor session and keep the existing paid-account portal accessible. Enrollment being off is not a reason to revoke existing access or hide cancellation.

The browser never writes paid entitlement state. Stripe lifecycle events update `public.billing_subscriptions` through the verified webhook, and signed-in clients may only read their own row.
