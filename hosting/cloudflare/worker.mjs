import { navigationIndex } from './cifp-index.mjs';
import aviationLayers from '../../api/aviation-layers.js';
import chartTile from '../../api/chart-tile.js';
import clientError from '../../api/client-error.js';
import faaMapFeatures from '../../api/faa-map-features.js';
import navdata from '../../api/navdata.js';
import navigationLookup from '../../api/navigation-lookup.js';
import notams from '../../api/notams.js';
import procedurePdf from '../../api/procedure-pdf.js';
import procedures from '../../api/procedures.js';
import tfrs from '../../api/tfrs.js';
import weather from '../../api/weather.js';
import windsAloft from '../../api/winds-aloft.js';

const handlers = Object.freeze({
  'aviation-layers': aviationLayers, 'chart-tile': chartTile, 'client-error': clientError,
  'faa-map-features': faaMapFeatures, navdata, 'navigation-lookup': navigationLookup,
  notams, 'procedure-pdf': procedurePdf, procedures, tfrs, weather, 'winds-aloft': windsAloft,
});
const aliases = new Set(['airport-search', 'nearby-airports', 'navigation']);
const maxBody = 256 * 1024;
const reply = (status, error) => Response.json({ error }, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
});

async function readBody(request) {
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return body + decoder.decode();
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel().catch(() => {});
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

const selfRoutes = new Map([['/api/navigation', 'GET'], ['/api/notams', 'GET'], ['/api/winds-aloft', 'POST']]);

const runtime = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }
    const match = /^\/api\/([a-z-]+)\/?$/.exec(url.pathname);
    if (!match) return reply(404, 'Unknown API endpoint.');
    const name = match[1];
    const isAlias = aliases.has(name);
    const handler = isAlias ? handlers['navigation-lookup'] : Object.hasOwn(handlers, name) && handlers[name];
    if (!handler) return reply(404, 'Unknown API endpoint.');

    try {
      let body;
      if (!['GET', 'HEAD'].includes(request.method)) {
        const length = Number(request.headers.get('Content-Length'));
        if (length > maxBody) return reply(413, 'Request is too large.');
        body = await readBody(request);
        if (body === null) return reply(413, 'Request is too large.');
        if (body && request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/json') {
          try { body = JSON.parse(body); } catch { /* Let the endpoint handle malformed bodies. */ }
        }
      }

      const query = Object.create(null);
      for (const [key, value] of url.searchParams) {
        if (!Object.hasOwn(query, key)) query[key] = value;
        else query[key] = [].concat(query[key], value);
      }
      if (isAlias) query.pdLookup = name;

      const isNavigation = handler === handlers['navigation-lookup'] && query.pdLookup === 'navigation';
      const indexed = isNavigation ? navigationIndex(request, env.ASSETS) : null;
      const ident = String(query.ident || '').toUpperCase();
      if (indexed && request.method === 'GET' && query.product === 'procedures' && /^[-A-Z0-9]{2,8}$/.test(ident)) {
        try { return await indexed.procedures(query.at || Date.now(), ident); }
        catch (error) { return reply(503, error.message || 'Current FAA navigation data unavailable.'); }
      }
      const isRouteReview = handler === handlers['navigation-lookup'] && !isAlias &&
        ['route-review-briefing', 'route-review-resolve'].includes(query.pdLookup);
      const fetchPilotDesk = (target, init) => {
        const endpoint = new URL(target);
        if (endpoint.origin !== 'https://www.pilot-desk.com' ||
            selfRoutes.get(endpoint.pathname) !== (init?.method || 'GET')) {
          throw Error('Unsupported internal route-review request.');
        }
        // Use the current Worker and its assets, not production DNS (which may still point to Vercel).
        return runtime.fetch(new Request(new URL(endpoint.pathname + endpoint.search, url.origin), init), env);
      };
      const headers = new Headers({ 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' });
      let response;
      const res = {
        statusCode: 200,
        headersSent: false,
        setHeader(key, value) { headers.set(key, value); },
        status(code) { this.statusCode = code; return this; },
        end(value) {
          const empty = request.method === 'HEAD' || [204, 205, 304].includes(this.statusCode);
          response = new Response(empty ? null : (value ?? null), { status: this.statusCode, headers });
          this.headersSent = true;
          return this;
        },
        json(value) {
          headers.set('Content-Type', 'application/json; charset=utf-8');
          return this.end(JSON.stringify(value));
        },
        send(value) { return this.end(value); },
        sendWebStream(stream) { return this.end(stream); },
      };
      await handler({
        method: request.method,
        url: url.pathname + url.search,
        headers: Object.fromEntries(request.headers),
        query,
        body,
        ...(indexed ? { loadIndexedNavigation: indexed.load } : {}),
        ...(isRouteReview ? { fetchPilotDesk } : {}),
      }, res);
      return response ?? reply(502, 'This service did not return a response.');
    } catch {
      return reply(502, 'This service is temporarily unavailable.');
    }
  },
};

export default runtime;
