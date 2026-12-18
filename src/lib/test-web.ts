// Helpers for the test_web MCP tool: fixed commands, stateless sessions,
// building one runnable HTML page from a space and a static page summary.

export type TestWebAction =
  | { type: 'click'; selector?: string; text?: string; x?: number; y?: number }
  | { type: 'fill'; selector: string; text: string }
  | { type: 'type'; selector: string; text: string }
  | { type: 'press'; selector?: string; key: string }
  | { type: 'select'; selector: string; value: string }
  | { type: 'wait'; ms: number }
  | { type: 'scroll'; selector?: string; x?: number; y?: number }
  | { type: 'inspect'; selector?: string }
  | { type: 'screenshot' };

export const OK = 'ok server' as const;
export const FAIL = 'fallo no server' as const;

export const MAX_ACTIONS = 80;

export function validateTestWebAction(value: unknown): TestWebAction | null {
  if (!value || typeof value !== 'object') return null;
  const a = value as Record<string, unknown>;
  const str = (v: unknown, max = 500) => typeof v === 'string' && v.length > 0 && v.length <= max;
  const selector = (v: unknown) => str(v, 500);
  const coord = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10000;
  switch (a.type) {
    case 'click':
      if (a.selector !== undefined && !selector(a.selector)) return null;
      if (a.text !== undefined && !str(a.text, 200)) return null;
      if (a.x !== undefined && !coord(a.x)) return null;
      if (a.y !== undefined && !coord(a.y)) return null;
      if (!a.selector && !a.text && (a.x === undefined || a.y === undefined)) return null;
      return { type: 'click', ...(a.selector ? { selector: a.selector as string } : {}), ...(a.text ? { text: a.text as string } : {}), ...(a.x !== undefined ? { x: a.x as number } : {}), ...(a.y !== undefined ? { y: a.y as number } : {}) };
    case 'fill':
    case 'type':
      if (!selector(a.selector) || !str(a.text, 2000)) return null;
      return { type: a.type, selector: a.selector as string, text: a.text as string };
    case 'press':
      if (a.selector !== undefined && !selector(a.selector)) return null;
      if (!str(a.key, 40)) return null;
      return { type: 'press', ...(a.selector ? { selector: a.selector as string } : {}), key: a.key as string };
    case 'select':
      if (!selector(a.selector) || typeof a.value !== 'string' || a.value.length > 500) return null;
      return { type: 'select', selector: a.selector as string, value: a.value };
    case 'wait':
      if (typeof a.ms !== 'number' || !Number.isInteger(a.ms) || a.ms < 0 || a.ms > 60000) return null;
      return { type: 'wait', ms: a.ms };
    case 'scroll':
      if (a.selector !== undefined && !selector(a.selector)) return null;
      if (a.x !== undefined && !coord(a.x)) return null;
      if (a.y !== undefined && !coord(a.y)) return null;
      return { type: 'scroll', ...(a.selector ? { selector: a.selector as string } : {}), ...(a.x !== undefined ? { x: a.x as number } : {}), ...(a.y !== undefined ? { y: a.y as number } : {}) };
    case 'inspect':
      if (a.selector !== undefined && !selector(a.selector)) return null;
      return { type: 'inspect', ...(a.selector ? { selector: a.selector as string } : {}) };
    case 'screenshot':
      return { type: 'screenshot' };
    default:
      return null;
  }
}

export const MAX_SLEEP_SECONDS = 60;
export const MAX_SESSION_COMMANDS = 40;

/** Parses one fixed command. Anything that is not exactly a fixed command returns null. */
export function parseTestWebCommand(raw: string): TestWebCommand | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  const m = /^depof (toque|slep|tiempo|barra|escribir)(?: (.*))?$/i.exec(text);
  if (!m) return null;
  const verb = (m[1] ?? '').toLowerCase();
  const arg = (m[2] ?? '').trim();
  if (verb === 'tiempo') return arg ? null : { cmd: 'tiempo' };
  if (verb === 'barra') return !arg || /^espaciadora$/i.test(arg) ? { cmd: 'barra' } : null;
  if (verb === 'escribir') {
    // Field name must be quoted so it can contain spaces: depof escribir "Tu nombre" Ana
    const w = /^["“'‘]([^"”'’]{1,80})["”'’]\s+([\s\S]{1,500})$/.exec(raw.trim().replace(/^depof\s+escribir\s+/i, ''));
    if (!w) return null;
    const field = (w[1] ?? '').trim();
    const value = w[2] ?? '';
    return field && value ? { cmd: 'escribir', field, text: value } : null;
  }
  if (verb === 'slep') {
    const s = /^(\d+(?:[.,]\d+)?)\s*(?:s|seg|segundos)?$/i.exec(arg);
    if (!s) return null;
    const seconds = Number((s[1] ?? '').replace(',', '.'));
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > MAX_SLEEP_SECONDS) return null;
    return { cmd: 'slep', seconds: Math.round(seconds * 10) / 10 };
  }
  const target = arg.replace(/^["'“‘]+|["'”’]+$/g, '').trim();
  if (!target || target.length > 120) return null;
  return { cmd: 'toque', target };
}

export function formatCommand(c: TestWebCommand): string {
  if (c.cmd === 'toque') return `depof toque ${c.target}`;
  if (c.cmd === 'slep') return `depof slep ${c.seconds}`;
  if (c.cmd === 'barra') return 'depof barra';
  if (c.cmd === 'escribir') return `depof escribir "${c.field}" ${c.text}`;
  return 'depof tiempo';
}

export interface TestWebSession { v: 2; space_id: string; actions: TestWebAction[] }

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): string {
  const bin = atob(token.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
}

export function encodeSession(session: TestWebSession): string {
  return toBase64Url(JSON.stringify(session));
}

/** Decodes a session token. A token only carries action history, never permissions. */
export function decodeSession(token: string): TestWebSession | null {
  try {
    const data: unknown = JSON.parse(fromBase64Url(token));
    if (!data || typeof data !== 'object') return null;
    const d = data as { v?: unknown; space_id?: unknown; actions?: unknown };
    if (d.v !== 2 || typeof d.space_id !== 'string' || !Array.isArray(d.actions) || d.actions.length > MAX_ACTIONS) return null;
    const actions = d.actions.map(validateTestWebAction);
    if (actions.some(action => !action)) return null;
    return { v: 2, space_id: d.space_id, actions: actions as TestWebAction[] };
  } catch {
    return null;
  }
}

function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function resolveRef(fromFile: string, ref: string): string | null {
  if (/^(?:[a-z]+:)?\/\//i.test(ref) || /^(?:data|blob|javascript|mailto|tel):/i.test(ref)) return null;
  const clean = ref.split(/[?#]/)[0] ?? '';
  if (!clean) return null;
  if (clean.startsWith('/')) return normalizePath(clean);
  const dir = fromFile.includes('/') ? fromFile.slice(0, fromFile.lastIndexOf('/') + 1) : '';
  return normalizePath(dir + clean);
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
const attrValue = (tag: string, name: string) => { const m = attr(tag, name); return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null; };

export interface BuiltPage { entry: string; html: string; inlined: string[]; note: string | null }

/** Builds one self-contained HTML document from the space files (HTML, CSS and JS). */
export function buildTestPage(files: { path: string; content: string }[]): BuiltPage | null {
  const byPath = new Map(files.map(f => [normalizePath(f.path), f.content]));
  const htmlFiles = [...byPath.keys()].filter(p => /\.html?$/i.test(p));
  const entry = byPath.has('index.html') ? 'index.html' : htmlFiles.find(p => /(^|\/)index\.html?$/i.test(p)) ?? htmlFiles[0];
  if (!entry) return null;
  const inlined: string[] = [];
  let html = byPath.get(entry) ?? '';
  html = html.replace(/<link\b[^>]*>/gi, tag => {
    if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = attrValue(tag, 'href');
    const path = href ? resolveRef(entry, href) : null;
    const css = path ? byPath.get(path) : undefined;
    if (css === undefined || !path) return tag;
    inlined.push(path);
    return `<style data-depof-file="${path}">\n${css.replace(/<\/style/gi, '<\\/style')}\n</style>`;
  });
  html = html.replace(/<script\b([^>]*)>\s*<\/script>/gi, (whole, attrs: string) => {
    const tag = `<script${attrs}>`;
    const src = attrValue(tag, 'src');
    const path = src ? resolveRef(entry, src) : null;
    const js = path ? byPath.get(path) : undefined;
    if (js === undefined || !path) return whole;
    inlined.push(path);
    const type = attrValue(tag, 'type');
    const typeAttr = type ? ` type="${type}"` : '';
    return `<script${typeAttr} data-depof-file="${path}">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`;
  });
  const usesJsx = [...byPath.keys()].some(p => /\.(jsx|tsx|ts|vue|svelte)$/i.test(p));
  const note = usesJsx ? 'Este espacio tiene archivos JSX/TSX/Vue/Svelte: test_web ejecuta HTML, CSS y JS directos, así que esas partes pueden no verse igual que en el editor de depof.' : null;
  if (!/<html[\s>]/i.test(html)) html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`;
  return { entry, html, inlined, note };
}

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const stripTags = (s: string) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export interface PageSummary { titulo: string; texto: string; botones: string[]; enlaces: string[]; destinos: string[]; campos: string[]; encabezados: string[]; imagenes: string[]; recursosExternos: string[] }

/** Static summary of the page (what the AI can read before the live view runs scripts). */
export function summarizePage(html: string): PageSummary {
  const body = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const titulo = stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? '');
  const botones = new Set<string>();
  for (const m of body.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) { const t = stripTags(m[2] ?? '') || attrValue(`<b${m[1] ?? ''}>`, 'aria-label') || ''; if (t) botones.add(t.slice(0, 80)); }
  for (const m of body.matchAll(/<input\b[^>]*>/gi)) { const tag = m[0]; const type = (attrValue(tag, 'type') ?? '').toLowerCase(); if (['button', 'submit', 'reset'].includes(type)) { const v = attrValue(tag, 'value') ?? type; botones.add(decode(v).slice(0, 80)); } }
  for (const m of body.matchAll(/<(\w+)\b([^>]*(?:role\s*=\s*["']?button|onclick\s*=)[^>]*)>([\s\S]*?)<\/\1>/gi)) { const t = stripTags(m[3] ?? ''); if (t) botones.add(t.slice(0, 80)); }
  const enlaces = new Set<string>();
  for (const m of body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) { const t = stripTags(m[1] ?? ''); if (t) enlaces.add(t.slice(0, 80)); }
  const campos: string[] = [];
  for (const m of body.matchAll(/<(input|textarea|select)\b[^>]*>/gi)) {
    const tag = m[0]; const type = (attrValue(tag, 'type') ?? (m[1] ?? '').toLowerCase()).toLowerCase();
    if (['button', 'submit', 'reset', 'hidden'].includes(type)) continue;
    const label = attrValue(tag, 'placeholder') ?? attrValue(tag, 'name') ?? attrValue(tag, 'id') ?? type;
    campos.push(`${type}: ${decode(label)}`.slice(0, 80));
  }
  const bodyHtml = /<body[^>]*>([\s\S]*)<\/body>/i.exec(body)?.[1] ?? body;
  const destinos = [...body.matchAll(/<a\b[^>]*>/gi)].map(m => attrValue(m[0], 'href')).filter((v): v is string => !!v).slice(0, 60);
  const encabezados = [...body.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)].map(m => stripTags(m[1] ?? '').slice(0, 180)).filter(Boolean).slice(0, 40);
  const imagenes = [...body.matchAll(/<img\b[^>]*>/gi)].map(m => decode(attrValue(m[0], 'alt') ?? '')).filter(Boolean).slice(0, 40);
  const recursosExternos = [...html.matchAll(/<(?:script|img|iframe|source)\b[^>]*>|<link\b[^>]*>/gi)].map(m => attrValue(m[0], 'src') ?? attrValue(m[0], 'href')).filter((v): v is string => !!v && /^(?:https?:)?\/\//i.test(v)).slice(0, 60);
  return { titulo, texto: stripTags(bodyHtml).slice(0, 4000), botones: [...botones].slice(0, 60), enlaces: [...enlaces].slice(0, 60), destinos, campos: campos.slice(0, 40), encabezados, imagenes, recursosExternos };
}

/** A toque target is accepted when it matches a static button/link or appears in the page code (buttons made by JS). */
export function toqueTargetExists(target: string, summary: PageSummary, files: { path: string; content: string }[]): boolean {
  const t = target.toLocaleLowerCase('es');
  if ([...summary.botones, ...summary.enlaces].some(b => { const l = b.toLocaleLowerCase('es'); return l === t || l.includes(t) || t.includes(l); })) return true;
  return files.some(f => /\.(html?|js|mjs|jsx|tsx|ts)$/i.test(f.path) && f.content.toLocaleLowerCase('es').includes(t));
}

/** An escribir field is accepted when it matches a static field (placeholder, name, id) or appears in the page code. */
export function fieldExists(field: string, summary: PageSummary, files: { path: string; content: string }[]): boolean {
  const t = field.toLocaleLowerCase('es');
  if (summary.campos.some(c => c.toLocaleLowerCase('es').includes(t))) return true;
  return files.some(f => /\.(html?|js|mjs|jsx|tsx|ts)$/i.test(f.path) && f.content.toLocaleLowerCase('es').includes(t));
}
