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
env -u FAA_NOTAM_CLIENT_ID -u FAA_NOTAM_CLIENT_SECRET node qa/cloudflare-route-review.mjs
npx wrangler@4.173.1 deploy --dry-run --config wrangler.pilotdesk-preview.jsonc
npx wrangler@4.173.1 dev --local --ip 127.0.0.1 --port 8998 --config wrangler.pilotdesk-preview.jsonc
# In another terminal:
PD_PREVIEW_ORIGIN=http://127.0.0.1:8998 node qa/cloudflare-port-smoke.mjs
```

Static requests do not normally invoke a Worker. Explicit static rewrites retain
the .html and directory URLs and the legacy redirect targets. The Worker dispatches
existing API handlers without making any request back to Vercel. Route review
uses the same Worker for fix resolution, winds and NOTAMs, so it does not depend
on the public hostname switching first. Route-review fix lookups use the
current indexed FAA edition without a separate 24-hour cache. No FAA NOTAM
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

## Prepare a cutover candidate (no public deployment)
Run `node hosting/cloudflare/prepare.mjs --cutover-candidate` after a fresh
Astro build and FAA index. This writes a separate, indexable artifact with
the original production connection policy. It does not re-enable Vercel
telemetry. Verify the artifact using Wrangler dry-run with
`wrangler.pilotdesk-cutover.jsonc`, then use its local runtime with
`PD_CUTOVER_CANDIDATE=1 PD_PREVIEW_ORIGIN=http://127.0.0.1:8994 node qa/cloudflare-port-smoke.mjs`.
The cutover config disables workers.dev and has no DNS routes.

Before binding the production hostname, record the current apex and www
records, proxy states, redirects, TLS, and any existing Workers routes. Leave
mail, verification and other DNS records untouched. Cloudflare Custom Domains
cannot be created over an existing CNAME; do not remove that CNAME until the
replacement is gated and an exact restore record is captured. Keep an accessible
verified preview while validating the live hostname. A return to the old DNS
record is a configuration rollback, not an uptime solution if Vercel is still
disabled. Once the Cloudflare site is healthy, save that verified Worker
version as the baseline for subsequent rollbacks.

Keep Supabase Auth, profiles, saved data, Written Prep results, and billing
functions in their current Supabase project; the frontend still uses the
same production origin after cutover. Stripe stays in its existing account.
Do not switch billing on as part of this migration. Compare the actual
availability state and honor existing access checks.

For local browser parity, also run `node qa/cloudflare-offline-cutover.mjs`
with the Astro build served unchanged at `PD_BASELINE_ORIGIN` (default
`127.0.0.1:4173`) and the candidate in Wrangler at `PD_WORKER_ORIGIN`
(default `127.0.0.1:8994`). It switches the upstream under one browser
origin, simulates a real origin disconnect, and uses only synthetic account
and flight state. It does not exercise a hosted preview or live sign-in.

## Search and crawler checks for cutover
Keep the canonical hostname and paths unchanged. Run the same read-only
check on the preview, the local cutover artifact and, after an authorized
cutover, the live site:

```sh
python scripts/search-engine-health.py --origin http://127.0.0.1:8998 --preview --all-pages
python scripts/search-engine-health.py --origin http://127.0.0.1:8994 --all-pages
python scripts/search-engine-health.py --all-pages
```

For the hosted preview substitute its `pilotdesk-migration-preview.*.workers.dev`
HTTPS origin and keep `--preview`. The checker requests the sitemap index, every
listed or advertised child sitemap, the IndexNow verification file (read only),
and the published pages. It requires exact production canonicals on both hosts,
an unconditional noindex header on preview, no indexing block on live pages,
and real 404s for the retired tools. Crawler user agents test response behavior
only; they do not prove that actual Googlebot or Bingbot can reach the host.
After an authorized cutover, confirm crawler access with Search Console and
Bing Webmaster Tools. This script does not submit URLs or update either service.
