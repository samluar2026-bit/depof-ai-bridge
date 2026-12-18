import { createFileRoute } from '@tanstack/react-router';

const SOURCES: Record<string, string[]> = {
  react: [
    'https://unpkg.com/react@18/umd/react.production.min.js',
    'https://cdn.jsdelivr.net/npm/react@18/umd/react.production.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js',
  ],
  'react-dom': [
    'https://unpkg.com/react-dom@18/umd/react-dom.production.min.js',
    'https://cdn.jsdelivr.net/npm/react-dom@18/umd/react-dom.production.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js',
  ],
  esbuild: [
    'https://unpkg.com/esbuild-wasm@0.25.5/lib/browser.min.js',
    'https://cdn.jsdelivr.net/npm/esbuild-wasm@0.25.5/lib/browser.min.js',
  ],
  'esbuild-wasm': [
    'https://unpkg.com/esbuild-wasm@0.25.5/esbuild.wasm',
    'https://cdn.jsdelivr.net/npm/esbuild-wasm@0.25.5/esbuild.wasm',
  ],
};

export const Route = createFileRoute('/api/test-web/dependency/$name')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const sources = SOURCES[params.name];
        if (!sources) return new Response('Not found', { status: 404 });
        for (const url of sources) {
          try {
            const upstream = await fetch(url, { headers: { Accept: 'application/javascript,text/javascript;q=0.9,*/*;q=0.1' } });
            if (!upstream.ok) continue;
            const body = await upstream.arrayBuffer();
            if (body.byteLength === 0 || body.byteLength > (params.name === 'esbuild-wasm' ? 15_000_000 : 2_500_000)) continue;
            return new Response(body, {
              status: 200,
              headers: {
                'Content-Type': params.name === 'esbuild-wasm' ? 'application/wasm' : 'application/javascript; charset=utf-8',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=86400, s-maxage=604800',
                'X-Content-Type-Options': 'nosniff',
              },
            });
          } catch {
            // Try the next fixed, allowlisted upstream source.
          }
        }
        return new Response('Dependency unavailable from configured upstreams', {
          status: 502,
          headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
        });
      },
    },
  },
});
