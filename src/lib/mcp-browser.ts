// Modo navegador estable para la web de depof (https://depof.lovable.app) en /mcp.
// Lo usa src/server.ts antes de pasar la petición al MCP:
//  - responde JSON normal en vez de stream SSE (sin sesión; la conexión se cierra al responder);
//  - acepta cualquier cabecera Accept (no devuelve 406);
//  - preflight CORS amplio y cabeceras CORS también en los errores;
//  - corta limpio con un error JSON-RPC legible si una llamada tarda demasiado.
// Claude, ChatGPT, Cursor y el resto de clientes (sin Origin de depof) reciben la respuesta normal.

// "null" es el Origin que manda el navegador desde las webs de depof: corren en un iframe
// sandbox sin allow-same-origin (vista previa del editor y /p/{dominio}).
export const BROWSER_ORIGINS = new Set(["https://depof.lovable.app", "null"]);
// La mayoría de herramientas responden en 1–5 s; publicar_con_servidor y test_web pueden tardar más.
const BROWSER_TIMEOUT_MS = 55_000;

function corsHeaders(origin: string, request: Request): Record<string, string> {
  const requested = request.headers.get("access-control-request-headers");
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
    "access-control-allow-headers": requested || "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID",
    "access-control-expose-headers": "WWW-Authenticate, MCP-Protocol-Version, Mcp-Session-Id",
    "access-control-max-age": "86400",
    vary: "Origin, Access-Control-Request-Headers",
  };
}

function rpcId(body: string): unknown {
  try {
    const parsed = JSON.parse(body) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "id" in parsed) return (parsed as { id: unknown }).id;
  } catch { /* cuerpo no JSON */ }
  return null;
}

function jsonRpcError(origin: string, request: Request, id: unknown, status: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message } }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...corsHeaders(origin, request) },
  });
}

// Convierte una respuesta SSE del MCP en JSON normal: devuelve la respuesta JSON-RPC final
// (la que tiene id); si hubiera varias, las devuelve en un array.
function sseToJson(text: string): string | null {
  const messages: unknown[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).replace(/^ /, "")).join("\n");
    if (!data) continue;
    try { messages.push(JSON.parse(data)); } catch { /* bloque incompleto */ }
  }
  if (!messages.length) return null;
  const responses = messages.filter(m => m && typeof m === "object" && ("result" in m || "error" in m));
  if (responses.length === 1) return JSON.stringify(responses[0]);
  return JSON.stringify(responses.length ? responses : messages);
}

export async function handleBrowserMcp(request: Request, origin: string, next: (request: Request) => Promise<Response>): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin, request) });
  if (request.method !== "POST") return withCors(await next(request), origin, request);

  const body = await request.text();
  const id = rpcId(body);
  const headers = new Headers(request.headers);
  headers.set("accept", "application/json, text/event-stream");
  if (!headers.get("content-type")) headers.set("content-type", "application/json");
  // El origen ya se validó arriba; el MCP interno lo recibe como llamada sin navegador.
  headers.delete("origin");
  const inner = new Request(request.url, { method: "POST", headers, body });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">(resolve => { timer = setTimeout(() => resolve("timeout"), BROWSER_TIMEOUT_MS); });
  try {
    const work = (async () => {
      const response = await next(inner);
      const type = response.headers.get("content-type") || "";
      const text = await response.text();
      return { response, type, text };
    })();
    const result = await Promise.race([work, timeout]);
    if (result === "timeout") return jsonRpcError(origin, request, id, 504, `El MCP tardó más de ${BROWSER_TIMEOUT_MS / 1000} s en responder. Inténtalo de nuevo.`);

    const { response, type, text } = result;
    const out = new Headers();
    out.set("cache-control", "no-store");
    for (const [k, v] of Object.entries(corsHeaders(origin, request))) out.set(k, v);
    const session = response.headers.get("mcp-session-id");
    if (session) out.set("mcp-session-id", session);
    const protocol = response.headers.get("mcp-protocol-version");
    if (protocol) out.set("mcp-protocol-version", protocol);

    if (response.status === 202 || !text) return new Response(null, { status: response.status, headers: out });
    if (type.includes("text/event-stream")) {
      const json = sseToJson(text);
      if (json === null) return jsonRpcError(origin, request, id, 502, "El MCP respondió sin datos legibles. Inténtalo de nuevo.");
      out.set("content-type", "application/json; charset=utf-8");
      return new Response(json, { status: response.status, headers: out });
    }
    out.set("content-type", type || "application/json; charset=utf-8");
    return new Response(text, { status: response.status, headers: out });
  } catch (error) {
    return jsonRpcError(origin, request, id, 500, error instanceof Error ? `Error del MCP: ${error.message}` : "Error interno del MCP.");
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function withCors(response: Response, origin: string, request: Request): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders(origin, request))) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
