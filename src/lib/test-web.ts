import { parse } from '@babel/parser';

// JavaScript reducido a una API de pruebas. No se permite acceso al DOM,
// red, almacenamiento, navegación, funciones arbitrarias ni bucles.
export const OK = 'ok server' as const;
export const FAIL = 'fallo no server' as const;
export const MAX_SCRIPTS = 30;
export const MAX_CODE_LENGTH = 6000;
const PAGE_METHODS = new Set(['inspect','text','exists','count','click','fill','select','scroll','wait','assertText']);

export function validateTestWebCode(code: unknown): string | null {
  if (typeof code !== 'string' || !code.trim() || code.length > MAX_CODE_LENGTH) return null;
  try {
    const ast = parse(code, { sourceType: 'script', allowAwaitOutsideFunction: true });
    let nodes = 0;\n    let calls = 0;
    const visit = (node: any): boolean => {
      if (!node || typeof node !== 'object') return true;
      if (Array.isArray(node)) return node.every(visit);
      if (typeof node.type !== 'string') return true;
      nodes++;
      if (nodes > 300) return false;
      const allowed = new Set([
        'Program','ExpressionStatement','VariableDeclaration','VariableDeclarator',
        'Identifier','StringLiteral','NumericLiteral','BooleanLiteral','NullLiteral',
        'AwaitExpression','CallExpression','MemberExpression','ArrayExpression',
        'ObjectExpression','ObjectProperty','UnaryExpression','BinaryExpression',
        'LogicalExpression','IfStatement','BlockStatement','ConditionalExpression'
      ]);
      if (!allowed.has(node.type)) return false;
      if (node.type === 'Identifier') return node.name === 'page' || node.name === 'undefined' || /^[A-Za-z_$][\w$]*$/.test(node.name);
      if (node.type === 'VariableDeclaration' && !['const','let'].includes(node.kind)) return false;
      if (node.type === 'MemberExpression') {
        return node.computed === false && node.object?.type === 'Identifier' &&
          node.object.name === 'page' && node.property?.type === 'Identifier' &&
          PAGE_METHODS.has(node.property.name);
      }
      if (node.type === 'CallExpression') {
        return node.callee?.type === 'MemberExpression' &&
          node.callee.object?.type === 'Identifier' && node.callee.object.name === 'page' &&
          PAGE_METHODS.has(node.callee.property?.name) &&
          (node.arguments || []).every((arg: any) => arg.type !== 'SpreadElement' && visit(arg));
      }
      if (node.type === 'ObjectProperty' && node.computed) return false;
      for (const [key,value] of Object.entries(node)) {
        if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'comments' || key === 'tokens') continue;
        if (Array.isArray(value)) { if (!value.every(visit)) return false; }
        else if (value && typeof value === 'object' && typeof (value as any).type === 'string' && !visit(value)) return false;
      }
      return true;
    };
    return visit(ast.program) ? code.trim() : null;
  } catch { return null; }
}

export interface TestWebSession { v: 3; space_id: string; scripts: string[] }
export function encodeSession(session: TestWebSession): string {
  const bytes = new TextEncoder().encode(JSON.stringify(session));
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export function decodeSession(token: string): TestWebSession | null {
  try {
    const bin = atob(token.replace(/-/g,'+').replace(/_/g,'/'));
    const data: any = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0))));
    if (!data || data.v !== 3 || typeof data.space_id !== 'string' || !Array.isArray(data.scripts) || data.scripts.length > MAX_SCRIPTS) return null;
    const scripts = data.scripts.map(validateTestWebCode);
    if (scripts.some((script: string | null) => !script)) return null;
    return { v: 3, space_id: data.space_id, scripts: scripts as string[] };
  } catch { return null; }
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
