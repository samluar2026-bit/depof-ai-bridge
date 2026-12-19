import { createFileRoute } from '@tanstack/react-router';

// CORS fallback for pages run by test_web: when a space's fetch() is blocked by CORS
// ("Failed to fetch"), the runner retries through here. Public http(s) only, no cookies,
// size and time limits.
const MAX_BYTES = 3_000_000;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': '*' };
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:|metadata\.google)|\.(local|internal|localhost)$/i;
const DROP = new Set(['cookie', 'host', 'origin', 'referer', 'connection', 'content-length', 'accept-encoding', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'cf-connecting-ip']);

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const target = new URL(request.url).searchParams.get('url') ?? '';
  let url: URL;
  try { url = new URL(target); } catch { return new Response('url no válida', { status: 400, headers: CORS }); }
  if (!/^https?:$/.test(url.protocol) || PRIVATE.test(url.hostname)) return new Response('Destino no permitido', { status: 403, headers: CORS });
  const headers = new Headers();
  request.headers.forEach((v, k) => { if (!DROP.has(k.toLowerCase()) && !k.toLowerCase().startsWith('sec-')) headers.set(k, v); });
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
  if (body && body.byteLength > MAX_BYTES) return new Response('Cuerpo demasiado grande', { status: 413, headers: CORS });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const init: RequestInit = { method: request.method, headers, redirect: 'follow', signal: ctrl.signal };
    if (body) init.body = body;
    const upstream = await fetch(url.toString(), init);
    const data = await upstream.arrayBuffer();
    if (data.byteLength > MAX_BYTES) return new Response('Respuesta demasiado grande', { status: 502, headers: CORS });
    const out = new Headers(CORS);
    const type = upstream.headers.get('content-type');
    if (type) out.set('Content-Type', type);
    out.set('Cache-Control', 'no-store');
    return new Response(data, { status: upstream.status, headers: out });
  } catch (error) {
    return new Response(`No se pudo contactar ${url.hostname}: ${error instanceof Error ? error.message : String(error)}`, { status: 502, headers: CORS });
  } finally { clearTimeout(timer); }
}

export const Route = createFileRoute('/api/test-web/proxy')({
  server: { handlers: { GET: ({ request }) => handle(request), POST: ({ request }) => handle(request), PUT: ({ request }) => handle(request), PATCH: ({ request }) => handle(request), DELETE: ({ request }) => handle(request), OPTIONS: ({ request }) => handle(request) } },
});
