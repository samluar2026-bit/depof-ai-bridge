// Llama a las funciones de servidor de la web publicada de depof (las mismas que usa su botón
// «Publicar con servidor»). depof guarda los secretos de GitHub y Vercel; este MCP nunca los ve.
// El formato del cuerpo es el de TanStack Start (seroval JSON).

const DEPOF_ORIGIN = 'https://depof.lovable.app';

// IDs de src/lib/publish-github.functions.ts de depof (publishSpaceToGithub,
// connectGithubRepoToVercel, getVercelDeploymentStatus). Son estables mientras no cambien
// el archivo ni el nombre de la función; se pueden sobrescribir con variables de entorno.
export const DEPOF_SERVER_FNS = {
  publishToGithub: process.env['DEPOF_FN_PUBLISH_GITHUB'] || 'a27a810cd1d52bc9411c28f602a23664e2c78778dbfebdf197108ab702691619',
  connectVercel: process.env['DEPOF_FN_CONNECT_VERCEL'] || '09d1e3d8f63c7629fa40cfbcda7e5c63ee95e28c36f44e569a71d65cf7d59d07',
  deploymentStatus: process.env['DEPOF_FN_VERCEL_STATUS'] || '79cd1b2c1c4d99d18232c45a68b90c9f3821111b692362aed4c3e7024645e41c',
} as const;

type Node = Record<string, unknown>;

export function serovalEscape(input: string): string {
  let out = '';
  let last = 0;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    const r = c === 34 ? '\\"' : c === 92 ? '\\\\' : c === 10 ? '\\n' : c === 13 ? '\\r' : c === 8 ? '\\b'
      : c === 9 ? '\\t' : c === 12 ? '\\f' : c === 60 ? '\\x3C' : c === 0x2028 ? '\\u2028' : c === 0x2029 ? '\\u2029' : '';
    if (r) { out += input.slice(last, i) + r; last = i + 1; }
  }
  return out + input.slice(last);
}

export function serovalUnescape(input: string): string {
  return input.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)/g, (_m, seq: string) => {
    if (seq[0] === 'x' && seq.length === 3) return String.fromCharCode(parseInt(seq.slice(1), 16));
    if (seq[0] === 'u' && seq.length === 5) return String.fromCharCode(parseInt(seq.slice(1), 16));
    return ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '"': '"', '\\': '\\' } as Record<string, string>)[seq] ?? seq;
  });
}

export function serovalEncode(value: unknown): Node {
  let id = 0;
  const walk = (v: unknown): Node => {
    if (v === null) return { t: 2, s: 0 };
    if (v === undefined) return { t: 2, s: 1 };
    if (v === true) return { t: 2, s: 2 };
    if (v === false) return { t: 2, s: 3 };
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error('Número no válido en la petición.');
      return Object.is(v, -0) ? { t: 2, s: 4 } : { t: 0, s: v };
    }
    if (typeof v === 'string') return { t: 1, s: serovalEscape(v) };
    if (Array.isArray(v)) { const i = id++; return { t: 9, i, a: v.map(walk), o: 0 }; }
    if (typeof v === 'object') {
      const i = id++;
      const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
      return { t: 10, i, p: { k: entries.map(([k]) => serovalEscape(k)), v: entries.map(([, x]) => walk(x)) }, o: 0 };
    }
    throw new Error('Tipo de dato no admitido en la petición.');
  };
  return { t: walk(value), f: 127, m: [] };
}

export function serovalDecode(node: unknown): unknown {
  const refs = new Map<number, unknown>();
  const walk = (n: unknown): unknown => {
    if (!n || typeof n !== 'object') return n;
    const x = n as { t: number; s?: unknown; i?: number; a?: unknown[]; p?: { k: string[]; v: unknown[] } };
    switch (x.t) {
      case 0: return x.s;
      case 1: return serovalUnescape(String(x.s ?? ''));
      case 2: return [null, undefined, true, false, -0, Infinity, -Infinity, NaN][Number(x.s)] ?? null;
      case 4: return refs.get(Number(x.i));
      case 9: { const arr: unknown[] = []; refs.set(Number(x.i), arr); for (const item of x.a ?? []) arr.push(walk(item)); return arr; }
      case 10: case 11: {
        const obj: Record<string, unknown> = {}; refs.set(Number(x.i), obj);
        (x.p?.k ?? []).forEach((k, idx) => { obj[serovalUnescape(k)] = walk(x.p!.v[idx]); });
        return obj;
      }
      default: return null;
    }
  };
  const root = node && typeof node === 'object' && 't' in (node as Node) && 'f' in (node as Node) ? (node as Node)['t'] : node;
  return walk(root);
}

export async function callDepofServerFn<T = Record<string, unknown>>(id: string, data: unknown, timeoutMs = 60000): Promise<T> {
  const response = await fetch(`${DEPOF_ORIGIN}/_serverFn/${id}`, {
    method: 'POST',
    headers: {
      'x-tsr-serverFn': 'true',
      'content-type': 'application/json',
      accept: 'application/json',
      origin: DEPOF_ORIGIN,
      referer: `${DEPOF_ORIGIN}/`,
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify(serovalEncode({ data })),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  if (response.status === 404) throw new Error('depof no reconoce la función de publicación (puede que depof haya cambiado). Actualiza los IDs DEPOF_FN_* del MCP.');
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error(`El servidor de depof respondió HTTP ${response.status}: ${text.slice(0, 300) || 'sin contenido'}`); }
  const decoded = serovalDecode(parsed) as { result?: unknown; error?: unknown } | null;
  if (decoded && typeof decoded === 'object' && decoded.error) {
    const e = decoded.error as { message?: string };
    throw new Error(`El servidor de depof devolvió un error: ${typeof e === 'object' && e?.message ? e.message : String(e)}`);
  }
  if (!response.ok) throw new Error(`El servidor de depof respondió HTTP ${response.status}.`);
  return (decoded && typeof decoded === 'object' && 'result' in decoded ? decoded.result : decoded) as T;
}

// Variables del espacio mediante el endpoint oficial de Depof (/api/public/env).
// Los valores viajan solo entre servidores y nunca se devuelven al MCP, a GitHub ni a logs.
type EnvAction = 'crear' | 'guardar' | 'listar' | 'eliminar';
async function depofEnv<T>(payload: { action: EnvAction; space_id: string; user_name: string; name?: string; value?: string }): Promise<T> {
  const response = await fetch(`${DEPOF_ORIGIN}/api/public/env`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });
  const result = await response.json().catch(() => ({})) as { ok?: boolean; error?: string } & Record<string, unknown>;
  if (!response.ok || !result.ok) throw new Error(result.error ?? 'Depof no pudo procesar la variable.');
  return result as T;
}

export async function saveDepofEnvVar(spaceId: string, userName: string, name: string, value: string) {
  const r = await depofEnv<{ name?: string }>({ action: 'guardar', space_id: spaceId, user_name: userName, name, value });
  return { ok: true as const, name: r.name ?? name };
}

export async function createDepofEnvVar(spaceId: string, userName: string, name: string, value: string) {
  const r = await depofEnv<{ name?: string }>({ action: 'crear', space_id: spaceId, user_name: userName, name, value });
  return { ok: true as const, name: r.name ?? name };
}

export async function deleteDepofEnvVar(spaceId: string, userName: string, name: string) {
  await depofEnv({ action: 'eliminar', space_id: spaceId, user_name: userName, name });
  return { ok: true as const, name };
}

export async function listDepofEnvVars(spaceId: string, userName: string) {
  const r = await depofEnv<{ vars?: { name: string; created_at: string | null }[]; owner?: boolean }>({ action: 'listar', space_id: spaceId, user_name: userName });
  return { vars: r.vars ?? [], owner: !!r.owner };
}
