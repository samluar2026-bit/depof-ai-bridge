import { createFileRoute } from '@tanstack/react-router';
import { loadSpaceSources } from '@/lib/depof.server';
import { buildPreview } from '@/lib/space-preview/preview';
import { decodeSession } from '@/lib/test-web';
import { runnerScript } from '@/lib/test-web-runner';

// Serves a depof space as a real page (same builder as depof: HTML, React/JSX/TSX,
// Vue, Svelte, Preact, Lit, Python…) with the test_web runner injected.
// CSP sandbox gives the page an opaque origin so space code cannot touch this site.
export const Route = createFileRoute('/api/test-web/render')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const session = decodeSession(url.searchParams.get('s') ?? '');
        if (!session) return new Response('Sesión de test_web no válida.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        let files: { path: string; content: string }[];
        try { files = await loadSpaceSources(session.space_id); } catch { return new Response('No se pudo leer el espacio.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
        const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
        const host = request.headers.get('x-forwarded-host') ?? url.host;
        const proxy = `${proto}://${host}/api/test-web/proxy`;
        const page = buildPreview(files, undefined, { spaceId: session.space_id });
        const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${runnerScript({ actions: session.actions, proxy, liveTarget: url.searchParams.get('live') === '1' })}${page}`;
        return new Response(html, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex',
          },
        });
      },
    },
  },
});
