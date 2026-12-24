// Copia del motor de Depof Cloudflare y Redis (src/lib/depofEdge.ts del repo depof):
// mismo formato de .depof/edge.json, mismos valores por defecto, mismos límites y la misma consulta DNS.
// Mantener sincronizado con depof; el script que se inyecta en la web lo genera el propio depof al leer este archivo.
export type EdgeConfig = {
  // Redis
  cache: boolean;        // guarda la web y las respuestas GET repetidas
  cacheTtl: number;      // segundos
  sessions: boolean;     // recuerda sesión/contraseña sin volver a consultar
  sessionTtl: number;    // minutos
  storage: boolean;      // window.depof.kv (clave-valor estilo Redis)
  // Cloudflare
  cdn: boolean;          // service worker con caché de recursos (imágenes, fuentes, CSS, JS)
  protection: boolean;   // escudo de formularios y aviso anti self-XSS
  challenge: boolean;    // "Comprobando tu navegador…" una vez por sesión
  dnsPrefetch: boolean;  // dns-prefetch + preconnect a los dominios externos
  distribution: boolean; // carga diferida de imágenes/iframes y decodificación asíncrona
  purgedAt: number;      // "Purgar caché": todo lo guardado antes de esta fecha se descarta
  updatedBy?: string;
  updatedAt?: string;
};

export const EDGE_DEFAULTS: EdgeConfig = {
  cache: false, cacheTtl: 60, sessions: false, sessionTtl: 60, storage: false,
  cdn: false, protection: false, challenge: false, dnsPrefetch: false, distribution: false,
  purgedAt: 0,
};

export const EDGE_PATH = ".depof/edge.json";

export function normalizeEdge(value: unknown): EdgeConfig {
  const v = (value && typeof value === "object" ? value : {}) as Partial<EdgeConfig>;
  const num = (n: unknown, d: number, min: number, max: number) => { const x = Number(n); return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d; };
  return {
    ...EDGE_DEFAULTS,
    ...Object.fromEntries(Object.entries(v).filter(([k]) => k in EDGE_DEFAULTS || k === "updatedBy" || k === "updatedAt")),
    cacheTtl: num(v.cacheTtl, EDGE_DEFAULTS.cacheTtl, 5, 86400),
    sessionTtl: num(v.sessionTtl, EDGE_DEFAULTS.sessionTtl, 1, 10080),
    purgedAt: num(v.purgedAt, 0, 0, Number.MAX_SAFE_INTEGER),
  } as EdgeConfig;
}

export function edgeFromFiles(files: { path: string; content?: string | null }[]): EdgeConfig {
  const file = files.find((f) => f.path === EDGE_PATH);
  if (!file?.content) return { ...EDGE_DEFAULTS };
  try { return normalizeEdge(JSON.parse(file.content)); } catch { return { ...EDGE_DEFAULTS }; }
}

export const anyEdgeOn = (c: EdgeConfig) => c.cache || c.sessions || c.storage || c.cdn || c.protection || c.challenge || c.dnsPrefetch || c.distribution;

// ---------- DNS (consulta real a Cloudflare 1.1.1.1 por DNS sobre HTTPS) ----------
export type DnsAnswer = { name: string; type: number; TTL: number; data: string };
export const DNS_TYPES: Record<number, string> = { 1: "A", 2: "NS", 5: "CNAME", 15: "MX", 16: "TXT", 28: "AAAA", 6: "SOA", 65: "HTTPS" };
export async function dnsLookup(name: string, type: string): Promise<{ status: number; answers: DnsAnswer[] }> {
  const clean = name.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(clean)}&type=${encodeURIComponent(type)}`, { headers: { accept: "application/dns-json" } });
  if (!res.ok) throw new Error(`Cloudflare DNS respondió ${res.status}`);
  const data = await res.json();
  return { status: Number(data.Status) || 0, answers: Array.isArray(data.Answer) ? data.Answer : [] };
}

