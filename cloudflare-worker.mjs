import { PassThrough, Readable } from 'node:stream';
import routes from './cloudflare-routes.json';
import handler0 from './api/aviation-layers.js';
import handler1 from './api/chart-tile.js';
import handler2 from './api/client-error.js';
import handler3 from './api/faa-map-features.js';
import handler4 from './api/navdata.js';
import handler5 from './api/navigation-lookup.js';
import handler6 from './api/notams.js';
import handler7 from './api/procedure-pdf.js';
import handler8 from './api/procedures.js';
import handler9 from './api/tfrs.js';
import handler10 from './api/weather.js';
import handler11 from './api/winds-aloft.js';

const handlers = new Map([
  ['/api/aviation-layers', handler0],
  ['/api/chart-tile', handler1],
  ['/api/client-error', handler2],
  ['/api/faa-map-features', handler3],
  ['/api/navdata', handler4],
  ['/api/navigation-lookup', handler5],
  ['/api/notams', handler6],
  ['/api/procedure-pdf', handler7],
  ['/api/procedures', handler8],
  ['/api/tfrs', handler9],
  ['/api/weather', handler10],
  ['/api/winds-aloft', handler11],
]);
const redirects = new Map(routes.redirects.map(({ source, destination }) => [source, destination]));
const rewrites = new Map(routes.rewrites.filter(({ source }) => !source.includes(':')).map(({ source, destination }) => [source, destination]));
const headerRules = routes.headers.map(({ source, headers }) => [
  source === '/(.*)' ? /^\// :
    source === '/(.*\\.html)' ? /\.html$/ :
    source.endsWith('/(.*)') ? (path => path.startsWith(source.slice(0, -4))) :
    (path => path === source),
  headers
]);

async function invoke(handler, request, url) {
  const headers = new Headers();
  const res = Object.assign(new PassThrough(), {
    statusCode: 200,
    headersSent: false,
    setHeader(name, value) { headers.set(name, value); return this; },
    status(code) { this.statusCode = code; return this; },
    send(value) { this.end(value); return this; },
    json(value) {
      headers.set('Content-Type', 'application/json; charset=utf-8');
      return this.send(JSON.stringify(value));
    }
  });
  const req = {
    method: request.method,
    headers: Object.fromEntries(request.headers),
    query: Object.fromEntries(url.searchParams)
  };
  if (!['GET', 'HEAD'].includes(request.method) && request.body) {
    const body = await request.text();
    try { req.body = JSON.parse(body); }
    catch { req.body = body; }
  }
  await handler(req, res);
  const bodyless = request.method === 'HEAD' || [204, 205, 304].includes(res.statusCode);
  if (bodyless) res.destroy();
  return new Response(bodyless ? null : Readable.toWeb(res), { status: res.statusCode, headers });
}

async function fetchAsset(assets, request, url) {
  const pathname = url.pathname;
  if (pathname.endsWith('/')) url.pathname += 'index.html';
  const response = await assets.fetch(new Request(url, request));
  if (response.status !== 404 || /\.[^/]+$/.test(pathname)) return response;
  url.pathname = pathname.replace(/\/$/, '') + '.html';
  const fallback = await assets.fetch(new Request(url, request));
  return fallback.status === 404 ? response : fallback;
}

async function track(request, dataset) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Origin') !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const size = Number(request.headers.get('Content-Length'));
  if (!Number.isInteger(size) || size < 1 || size > 4096) return new Response(null, { status: 400 });
  let event;
  try { event = await request.json(); }
  catch { return new Response(null, { status: 400 }); }
  if (!event || typeof event.name !== 'string' || !/^[A-Za-z ]{1,64}$/.test(event.name)) {
    return new Response(null, { status: 400 });
  }
  const dimensions = ['type', 'tool', 'source', 'pageType', 'freshness', 'plan', 'device', 'guide'];
  dataset?.writeDataPoint({
    indexes: [event.name],
    blobs: [event.name, ...dimensions.map(key => {
      const value = event.data?.[key];
      return typeof value === 'string' && /^[a-z0-9-]{1,64}$/i.test(value) ? value : '';
    })],
    doubles: [1]
  });
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    if (pathname === '/api/analytics') return track(request, env.PILOTDESK_ANALYTICS);
    const redirect = redirects.get(pathname);
    if (redirect) {
      const target = new URL(redirect, url);
      target.search = url.search;
      return Response.redirect(target, 308);
    }
    const calculator = /^\/calculators\/([^/.]+)\/?$/.exec(pathname);
    const rewrite = rewrites.get(pathname) ?? (calculator && `/calculators/${calculator[1]}/index.html`);
    if (rewrite) {
      const target = new URL(rewrite, url);
      for (const [key, value] of target.searchParams) url.searchParams.set(key, value);
      url.pathname = target.pathname;
    }
    const handler = handlers.get(url.pathname.replace(/\/$/, ''));
    let response;
    try {
      response = handler
        ? await invoke(handler, request, url)
        : await fetchAsset(env.ASSETS, request, url);
    } catch (error) {
      console.error('PilotDesk request failed', pathname, error);
      response = Response.json({ error: 'Request failed.' }, { status: 500 });
    }
    const headers = new Headers(response.headers);
    for (const [pattern, values] of headerRules) {
      if ((typeof pattern === 'function' ? pattern(pathname) : pattern.test(pathname))) {
        for (const { key, value } of values) headers.set(key, value);
      }
    }
    if (url.hostname.endsWith('.workers.dev')) headers.set('X-Robots-Tag', 'noindex');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
