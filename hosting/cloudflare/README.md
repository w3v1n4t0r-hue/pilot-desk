# PilotDesk Cloudflare migration preview
This branch adds an isolated Workers Static Assets preview. Do not attach either
production hostname to this configuration. It deliberately serves preview-wide
`X-Robots-Tag: noindex` and blocks browser connections to production account,
billing, and analytics endpoints. Use fictional routes and no real account data.
Production settings, DNS, Vercel, and Supabase are not changed by this branch.

## Build and verify without deploying
Using the repo's installed dependencies and Node 24:
```sh
npm run build
node hosting/cloudflare/fetch-cifp-index.mjs
node hosting/cloudflare/prepare.mjs
node qa/cloudflare-port-smoke.mjs
npx wrangler@4.173.1 deploy --dry-run --config wrangler.pilotdesk-preview.jsonc
npx wrangler@4.173.1 dev --local --ip 127.0.0.1 --port 8998 --config wrangler.pilotdesk-preview.jsonc
# In another terminal:
PD_PREVIEW_ORIGIN=http://127.0.0.1:8998 node qa/cloudflare-port-smoke.mjs
```

Static requests do not normally invoke a Worker. Explicit static rewrites retain
the .html and directory URLs and the legacy redirect targets. The Worker dispatches
existing API handlers without making any request back to Vercel. No FAA NOTAM
credentials are required or supplied for the preview; it should report that
authenticated NOTAM access is unconfigured. The preview does not collect traffic
analytics or send anything to Vercel Analytics or Speed Insights.

To reproduce the index with local official archives, run
`node hosting/cloudflare/build-cifp-index.mjs <FAA URL> <ZIP> [<next FAA URL> <ZIP>]`.
Check both source editions and response parity with
`node qa/cloudflare-cifp-parity.mjs <current ZIP> <next ZIP>`. Build artifacts
and downloaded FAA archives are not checked in.

## Before any public cutover
1. Deploy only the separate preview in Trevor's Cloudflare account. Confirm
   noindex, same URL/redirect behavior, and genuine 404s. The current config
   contains no custom domains.
2. Exercise live public aviation sources on Cloudflare. Test cold airport lookup,
   indexed FAA CIFP route validation, procedure metadata/PDF streaming, weather
   failures and stale data, and bulky map/outlook feeds. The Cloudflare build
   pre-indexes current and published next FAA editions instead of parsing a full
   cycle in a request. It refuses to use an expired edition. Set up a refresh on
   each 28-day FAA cycle before production, and watch the archive and build for
   failures. Check actual Free-tier CPU, not just local execution or wall time.
3. With a staging backend or approved isolated account, test sign-in and
   account return URLs, saved flights, calculator gating, and Written Prep.
   Recheck guest practice, returning offline users, and member billing state
   without making any live payment. Keep production secrets out of preview.
4. Prepare explicitly approved production settings (including the original
   browser connection policy and indexable public responses), compatible traffic
   analytics, verified DNS rollback, and a hostname-level smoke test. Keep
   `www.pilot-desk.com` and its existing canonical paths to preserve search links
   and browser-local data. Do not mix a URL redesign into this migration.
