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
  babel: [
    'https://unpkg.com/@babel/standalone/babel.min.js',
    'https://cdn.jsdelivr.net/npm/@babel/standalone/babel.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/babel-standalone/7.26.4/babel.min.js',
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
            if (body.byteLength === 0 || body.byteLength > 2_500_000) continue;
            return new Response(body, {
              status: 200,
              headers: {
                'Content-Type': 'application/javascript; charset=utf-8',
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
