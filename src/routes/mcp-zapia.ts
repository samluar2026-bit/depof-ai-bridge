// Endpoint MCP para Zapia: mismas 22 herramientas que /mcp, protegido con una clave.
// La clave se guarda como secreto del proyecto ZAPIA_MCP_KEY (Lovable → More → Secrets).
// Zapia la envía como "Authorization: Bearer <clave>" o "X-API-Key: <clave>".
// /mcp sigue igual (público). No toca la base de datos ni depof.auth.

import { createFileRoute } from "@tanstack/react-router";

import { createTanStackMcpHandler } from "@lovable.dev/mcp-js/stacks/tanstack";

const loadMcp = () => import("../lib/mcp/index");

const mcpHandler = createTanStackMcpHandler(loadMcp, {
  resourcePath: "/mcp-zapia",
  trustForwardedHost: true,
  trustForwardedProto: true,
});

function readKey(request: Request): string {
  const apiKey = request.headers.get("x-api-key")?.trim();
  if (apiKey) return apiKey;
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  return authorization.replace(/^Bearer\s+/i, "").trim();
}

// Comparación en tiempo constante para no filtrar la clave por tiempos de respuesta.
function sameKey(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export const Route = createFileRoute("/mcp-zapia")({
  server: {
    handlers: {
      ANY: async (ctx) => {
        const expected = process.env['ZAPIA_MCP_KEY']?.trim();
        if (!expected) return jsonError(503, "Falta configurar el secreto ZAPIA_MCP_KEY.");
        const provided = readKey(ctx.request);
        if (!provided || !sameKey(provided, expected)) {
          return new Response(JSON.stringify({ error: "Clave de Zapia inválida o ausente." }), {
            status: 401,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "www-authenticate": 'Bearer realm="depof-mcp-zapia"',
            },
          });
        }
        return mcpHandler(ctx);
      },
    },
  },
});
