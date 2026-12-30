// node y npm integrados en el servidor del MCP (sin navegador y sin procesos).
// El MCP corre en un Worker sin node/npm, así que:
// - node ejecuta JavaScript con un intérprete escrito en JS (sval), con fs/path/process
//   simulados sobre los archivos del espacio y paquetes npm cargados desde esm.sh;
// - npm install/uninstall/view/run… consulta el registro real de npm y actualiza package.json.
// Así la IA puede usar node y npm sin que nadie tenga que abrir ni instalar nada.

import Sval from 'sval';
import { parse } from 'acorn';
import semver from 'semver';

export const NODE_VERSION = 'v20.19.0';
export const NPM_VERSION = '10.8.2';
const RUN_TIMEOUT_MS = 20_000;
const MAX_MODULES = 300;
const MAX_MODULE_BYTES = 8_000_000;
const MAX_OUT = 200_000;
const REGISTRY = 'https://registry.npmjs.org/';
const ESM_CDN = 'https://esm.sh/';

export type VfsEntry = { name: string; dir: boolean };
export type Vfs = {
  read(path: string): string | undefined;
  write(path: string, content: string): void;
  remove(path: string): void;
  isDir(path: string): boolean;
  list(dir: string): VfsEntry[];
  mkdir(path: string): void;
};
export type RuntimeCtx = { fs: Vfs; cwd: string; exec: (command: string, cwd: string) => Promise<{ out: string; code: number }> };
type Out = { out: string; code: number };

// ---------- path (posix) ----------
function normalizeParts(p: string) {
  const out: string[] = [];
  for (const seg of p.split('/')) { if (!seg || seg === '.') continue; if (seg === '..') out.pop(); else out.push(seg); }
  return out;
}
const pathModule = {
  sep: '/', delimiter: ':',
  normalize: (p: string) => { const abs = p.startsWith('/'); const r = normalizeParts(p).join('/'); return (abs ? '/' : '') + (r || (abs ? '' : '.')) + (p.endsWith('/') && r ? '/' : ''); },
  isAbsolute: (p: string) => p.startsWith('/'),
  join: (...parts: string[]) => pathModule.normalize(parts.filter(x => x !== '').join('/') || '.'),
  resolve: (...parts: string[]) => { let acc = ''; for (let i = parts.length - 1; i >= 0 && !acc.startsWith('/'); i--) acc = parts[i] + (acc ? '/' + acc : ''); if (!acc.startsWith('/')) acc = currentCwd + '/' + acc; return '/' + normalizeParts(acc).join('/'); },
  dirname: (p: string) => { const parts = p.replace(/\/+$/, '').split('/'); parts.pop(); const d = parts.join('/'); return d || (p.startsWith('/') ? '/' : '.'); },
  basename: (p: string, ext?: string) => { const b = p.replace(/\/+$/, '').split('/').pop() ?? ''; return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; },
  extname: (p: string) => { const b = pathModule.basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; },
  relative: (from: string, to: string) => { const a = normalizeParts(pathModule.resolve(from)); const b = normalizeParts(pathModule.resolve(to)); let i = 0; while (i < a.length && a[i] === b[i]) i++; return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/'); },
  parse: (p: string) => { const base = pathModule.basename(p); const ext = pathModule.extname(p); return { root: p.startsWith('/') ? '/' : '', dir: pathModule.dirname(p), base, ext, name: ext ? base.slice(0, -ext.length) : base }; },
  format: (o: { dir?: string; root?: string; base?: string; name?: string; ext?: string }) => (o.dir ? o.dir + '/' : o.root ?? '') + (o.base ?? (o.name ?? '') + (o.ext ?? '')),
  toNamespacedPath: (p: string) => p,
};
(pathModule as Record<string, unknown>)['posix'] = pathModule;
let currentCwd = '/';
const toSpacePath = (p: string) => normalizeParts(pathModule.resolve(String(p))).join('/');

// ---------- util.inspect / format ----------
function inspect(value: unknown, opts: { depth?: number } = {}, seen = new Set<unknown>(), level = 0, top = true): string {
  const depth = opts.depth ?? 2;
  if (typeof value === 'string') return top ? value : `'${value.replace(/'/g, "\\'")}'`;
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'symbol') return value.toString();
  if (value === null || typeof value !== 'object' && typeof value !== 'function') return String(value);
  if (typeof value === 'function') { const n = (value as { name?: string }).name; return /^class\s/.test(Function.prototype.toString.call(value)) ? `[class ${n || '(anonymous)'}]` : `[Function: ${n || '(anonymous)'}]`; }
  if (seen.has(value)) return '[Circular *1]';
  if (value instanceof Error) return value.stack && value.stack.includes(value.message) ? value.stack.split('\n').slice(0, 4).join('\n') : `${value.name}: ${value.message}`;
  if (value instanceof Date) return isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (value instanceof RegExp) return String(value);
  if (level > depth) return Array.isArray(value) ? '[Array]' : '[Object]';
  seen.add(value);
  const inner = (v: unknown) => inspect(v, opts, seen, level + 1, false);
  let res: string;
  if (Array.isArray(value)) {
    const items = value.slice(0, 100).map(inner); if (value.length > 100) items.push(`... ${value.length - 100} more items`);
    res = wrap('[', items, ']');
  } else if (value instanceof Map) res = `Map(${value.size}) ` + wrap('{', [...value].slice(0, 100).map(([k, v]) => `${inner(k)} => ${inner(v)}`), '}');
  else if (value instanceof Set) res = `Set(${value.size}) ` + wrap('{', [...value].slice(0, 100).map(inner), '}');
  else if (value instanceof Promise) res = 'Promise { <pending> }';
  else {
    const proto = Object.getPrototypeOf(value);
    const name = proto && proto !== Object.prototype && proto.constructor?.name ? proto.constructor.name + ' ' : proto === null ? '[Object: null prototype] ' : '';
    const items = Object.keys(value).slice(0, 100).map(k => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`}: ${inner((value as Record<string, unknown>)[k])}`);
    res = items.length ? name + wrap('{', items, '}') : name + '{}';
  }
  seen.delete(value);
  return res;
}
function wrap(open: string, items: string[], close: string) {
  if (!items.length) return open + close;
  const flat = `${open} ${items.join(', ')} ${close}`;
  return flat.length <= 72 && !flat.includes('\n') ? flat : `${open}\n${items.map(i => '  ' + i.replace(/\n/g, '\n  ')).join(',\n')}\n${close}`;
}
function format(...args: unknown[]): string {
  if (typeof args[0] === 'string' && /%[sdifjoOc%]/.test(args[0])) {
    let i = 1;
    const head = (args[0] as string).replace(/%([sdifjoOc%])/g, (m, f: string) => {
      if (f === '%') return '%';
      if (i >= args.length) return m;
      const v = args[i++];
      switch (f) { case 's': return typeof v === 'string' ? v : inspect(v, {}, new Set(), 0, false); case 'd': case 'i': return String(f === 'i' ? parseInt(String(v), 10) : Number(v)); case 'f': return String(parseFloat(String(v))); case 'j': return JSON.stringify(v); case 'c': return ''; default: return inspect(v, {}, new Set(), 0, false); }
    });
    return [head, ...args.slice(i).map(a => inspect(a))].join(' ');
  }
  return args.map(a => inspect(a)).join(' ');
}

// ---------- npm registry ----------
type Packument = { name: string; 'dist-tags': Record<string, string>; versions: Record<string, { version: string; description?: string; dependencies?: Record<string, string> }>; description?: string };
const packumentCache = new Map<string, Promise<Packument>>();
function splitSpec(spec: string): { name: string; range: string } {
  const at = spec.startsWith('@') ? spec.indexOf('@', 1) : spec.indexOf('@');
  return at > 0 ? { name: spec.slice(0, at), range: spec.slice(at + 1) || 'latest' } : { name: spec, range: 'latest' };
}
const validName = (name: string) => /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name) && name.length <= 214;
async function fetchPackument(name: string, full = false): Promise<Packument> {
  if (!validName(name)) throw new Error(`npm error Nombre de paquete no válido: "${name}"`);
  const key = name + (full ? '#full' : '');
  let p = packumentCache.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(REGISTRY + name.replace('/', '%2f'), { headers: full ? {} : { accept: 'application/vnd.npm.install-v1+json' } });
      if (res.status === 404) throw new Error(`npm error 404 Not Found - '${name}' no existe en el registro de npm.`);
      if (!res.ok) throw new Error(`npm error ${res.status} al consultar ${name} en el registro de npm.`);
      return await res.json() as Packument;
    })();
    packumentCache.set(key, p);
    p.catch(() => packumentCache.delete(key));
  }
  return p;
}
async function resolveVersion(name: string, range: string) {
  const doc = await fetchPackument(name);
  const tagged = doc['dist-tags']?.[range];
  const version = tagged ?? semver.maxSatisfying(Object.keys(doc.versions ?? {}), range);
  if (!version) throw new Error(`npm error notarget No hay ninguna versión de ${name} que cumpla "${range}".`);
  return version;
}

// ---------- package.json ----------
type Pkg = { name?: string; version?: string; scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; main?: string; type?: string; [k: string]: unknown };
function findPkg(fs: Vfs, cwd: string): string | null {
  const parts = cwd ? cwd.split('/') : [];
  for (let i = parts.length; i >= 0; i--) { const p = [...parts.slice(0, i), 'package.json'].join('/'); if (fs.read(p) !== undefined) return p; }
  return null;
}
function readPkg(fs: Vfs, path: string): Pkg {
  try { return JSON.parse(fs.read(path) ?? '{}') as Pkg; } catch { throw new Error(`npm error JSON.parse: ${path} no es un JSON válido.`); }
}
const writePkg = (fs: Vfs, path: string, pkg: Pkg) => fs.write(path, JSON.stringify(pkg, null, 2) + '\n');
function depsOf(fs: Vfs, cwd: string): Record<string, string> {
  const p = findPkg(fs, cwd);
  if (!p) return {};
  try { const pkg = readPkg(fs, p); return { ...pkg.devDependencies, ...pkg.dependencies }; } catch { return {}; }
}

// ---------- módulos ----------
const BUILTINS = new Set(['fs', 'fs/promises', 'path', 'path/posix', 'os', 'util', 'events', 'process', 'assert', 'assert/strict', 'util/types', 'stream/promises', 'tty', 'url', 'crypto', 'timers', 'timers/promises', 'readline', 'buffer', 'child_process', 'http', 'https', 'net', 'stream', 'zlib', 'worker_threads', 'module', 'string_decoder', 'querystring']);
type ModKind = 'builtin' | 'cjs' | 'esm' | 'json';
type ModRec = { id: string; kind: ModKind; code: string; filename: string; deps: Map<string, string> };

function walkAst(node: unknown, visit: (n: Record<string, unknown>) => void) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) walkAst(n, visit); return; }
  const n = node as Record<string, unknown>;
  if (typeof n['type'] === 'string') visit(n);
  for (const k in n) if (k !== 'loc' && k !== 'start' && k !== 'end') { const v = n[k]; if (v && typeof v === 'object') walkAst(v, visit); }
}
function analyze(code: string, preferEsm: boolean): { esm: boolean; specs: string[] } {
  let ast: unknown; let esm = false;
  const tryParse = (sourceType: 'module' | 'script') => parse(code, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: sourceType === 'script', allowAwaitOutsideFunction: true });
  try { ast = tryParse('module'); esm = (ast as { body: { type: string }[] }).body.some(s => /^(Import|Export)/.test(s.type)) || preferEsm; }
  catch { try { ast = tryParse('script'); } catch { return { esm: preferEsm, specs: [] }; } }
  const specs = new Set<string>();
  walkAst(ast, n => {
    const src = n['source'] as { type?: string; value?: unknown } | undefined;
    if ((n['type'] === 'ImportDeclaration' || n['type'] === 'ExportNamedDeclaration' || n['type'] === 'ExportAllDeclaration') && src && typeof src.value === 'string') specs.add(src.value);
    if (n['type'] === 'CallExpression') {
      const callee = n['callee'] as { type?: string; name?: string } | undefined;
      const arg = (n['arguments'] as { type?: string; value?: unknown }[] | undefined)?.[0];
      if (callee?.type === 'Identifier' && callee.name === 'require' && arg?.type === 'Literal' && typeof arg.value === 'string') specs.add(arg.value);
    }
  });
  return { esm, specs: [...specs] };
}

/** process.stdout / stderr con la forma de un stream (on, once, end…) para programas de npm. */
function streamShim(write: (s: string) => void, extra: Record<string, unknown>) {
  const self: Record<string, unknown> = {
    ...extra, writable: true,
    write: (c: unknown, enc?: unknown, cb?: unknown) => { write(typeof c === 'string' ? c : c instanceof Uint8Array ? new TextDecoder().decode(c) : String(c)); const f = typeof enc === 'function' ? enc : cb; if (typeof f === 'function') (f as () => void)(); return true; },
    end: (c?: unknown) => { if (c !== undefined && c !== null) write(String(c)); return self; },
    getWindowSize: () => [80, 24], hasColors: () => false, getColorDepth: () => 1, cursorTo: () => true, moveCursor: () => true, clearLine: () => true, clearScreenDown: () => true,
  };
  for (const k of ['on', 'once', 'off', 'addListener', 'removeListener', 'removeAllListeners', 'prependListener', 'setMaxListeners', 'cork', 'uncork', 'setEncoding', 'setDefaultEncoding']) self[k] = () => self;
  self['emit'] = () => false; self['listenerCount'] = () => 0; self['listeners'] = () => [];
  return self;
}

class Loader {
  mods = new Map<string, ModRec>();
  bytes = 0;
  constructor(private fs: Vfs, private projectDir: string) {}

  private fileCandidates(p: string) { return [p, p + '.js', p + '.mjs', p + '.cjs', p + '.json', p + '/index.js', p + '/index.mjs', p + '/index.json']; }
  resolveFile(abs: string): string | null {
    const base = normalizeParts(abs).join('/');
    if (this.fs.isDir(base)) {
      const pj = this.fs.read(base ? base + '/package.json' : 'package.json');
      if (pj) { try { const main = (JSON.parse(pj) as Pkg).main; if (main) { const r = this.resolveFile('/' + (base ? base + '/' : '') + main); if (r) return r; } } catch { /* ignorar */ } }
    }
    for (const c of this.fileCandidates(base)) if (c && this.fs.read(c) !== undefined) return c;
    return null;
  }

  resolve(spec: string, from: string): string {
    const bare = spec.replace(/^node:/, '');
    if (BUILTINS.has(bare) && !from.startsWith('url:')) return 'builtin:' + bare;
    if (from.startsWith('url:')) {
      if (spec.startsWith('node:') || BUILTINS.has(spec)) return 'builtin:' + bare;
      const base = from.slice(4);
      if (/^(\.{0,2}\/|https?:)/.test(spec)) return 'url:' + new URL(spec, base).href;
      return 'url:' + ESM_CDN + spec + (spec.includes('?') ? '' : '?target=es2022');
    }
    if (spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/')) {
      const dir = pathModule.dirname('/' + from.slice(5));
      const abs = spec.startsWith('/') ? spec : pathModule.resolve(dir, spec);
      const file = this.resolveFile(abs);
      if (!file) throw codeError(`Cannot find module '${spec}'`, 'MODULE_NOT_FOUND');
      return 'file:' + file;
    }
    if (/^https?:\/\//.test(spec)) return 'url:' + spec;
    const parts = spec.split('/');
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0] ?? spec;
    const sub = spec.slice(name.length);
    if (!validName(name)) throw codeError(`Cannot find module '${spec}'`, 'MODULE_NOT_FOUND');
    const inNodeModules = from.startsWith('file:node_modules/');
    const range = (inNodeModules ? depsOf(this.fs, pathModule.dirname('/' + from.slice(5)).slice(1))[name] : undefined) ?? depsOf(this.fs, this.projectDir)[name] ?? 'latest';
    const version = /^(npm:|file:|git|http|link:|workspace:)/.test(range) ? 'latest' : range;
    return 'url:' + ESM_CDN + `${name}@${encodeURIComponent(version)}${sub}?target=${inNodeModules ? 'node' : 'es2022'}`;
  }

  async load(id: string): Promise<void> {
    const pending = [id];
    while (pending.length) {
      const cur = pending.shift()!;
      if (this.mods.has(cur) || cur.startsWith('builtin:')) continue;
      if (this.mods.size >= MAX_MODULES) throw new Error(`Demasiados módulos (más de ${MAX_MODULES}).`);
      let code: string; let filename: string; let kind: ModKind;
      if (cur.startsWith('file:')) {
        filename = cur.slice(5); code = this.fs.read(filename) ?? '';
        if (filename.endsWith('.json')) { this.mods.set(cur, { id: cur, kind: 'json', code, filename: '/' + filename, deps: new Map() }); continue; }
        const pkgPath = findPkg(this.fs, pathModule.dirname('/' + filename).slice(1));
        const typeModule = pkgPath ? readPkgSafe(this.fs, pkgPath).type === 'module' : false;
        const a = analyze(code, filename.endsWith('.mjs') || (typeModule && !filename.endsWith('.cjs')));
        kind = a.esm ? 'esm' : 'cjs';
        const rec: ModRec = { id: cur, kind, code: code.replace(/^#!.*/, ''), filename: '/' + filename, deps: new Map() };
        for (const s of a.specs) { try { const r = this.resolve(s, cur); rec.deps.set(s, r); pending.push(r); } catch { /* se informa al ejecutar */ } }
        this.mods.set(cur, rec);
      } else {
        const url = cur.slice(4);
        let res = await fetch(url, { redirect: 'follow' });
        // esm.sh responde 500/502 mientras compila un paquete por primera vez: se reintenta.
        for (let attempt = 1; attempt <= 3 && res.status >= 500; attempt++) { await new Promise(r => setTimeout(r, 700 * attempt)); res = await fetch(url, { redirect: 'follow' }); }
        // Programas sin extensión (bin/uuid…): esm.sh no los sirve; se usa el archivo original de jsDelivr.
        if (res.status === 404 && url.startsWith(ESM_CDN) && /\?target=node$/.test(url)) {
          const raw = url.replace(ESM_CDN, 'https://cdn.jsdelivr.net/npm/').replace(/\?target=node$/, '');
          const alt = await fetch(raw, { redirect: 'follow' });
          if (alt.ok) res = alt;
        }
        if (!res.ok) throw codeError(res.status === 404 ? `Cannot find package '${url.replace(ESM_CDN, '').split('?')[0]}' (no existe en npm)` : `No se pudo descargar ${url} (HTTP ${res.status})`, 'MODULE_NOT_FOUND');
        code = await res.text();
        this.bytes += code.length;
        if (this.bytes > MAX_MODULE_BYTES) throw new Error('Los paquetes npm superan el límite de 8 MB para el node integrado.');
        filename = res.url || url;
        const a = analyze(code, true);
        const rec: ModRec = { id: cur, kind: 'esm', code, filename, deps: new Map() };
        for (const s of a.specs) { const r = this.resolve(s, 'url:' + filename); rec.deps.set(s, r); pending.push(r); }
        this.mods.set(cur, rec);
      }
    }
  }
}
function readPkgSafe(fs: Vfs, p: string): Pkg { try { return readPkg(fs, p); } catch { return {}; } }
function codeError(message: string, code: string) { const e = new Error(message) as Error & { code: string }; e.code = code; return e; }


// ---------- ESM → función (para ejecutar módulos ES de forma síncrona y con errores visibles) ----------
type Node = { type: string; start: number; end: number; [k: string]: unknown };
type EsmOut = { code: string; isAsync: boolean };
function esmToFunctionBody(code: string): EsmOut {
  const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, allowAwaitOutsideFunction: true }) as unknown as { body: Node[] };
  const edits: { start: number; end: number; text: string }[] = [];
  const head: string[] = [];
  const getters: string[] = [];
  const nsVar = new Map<string, string>();
  const ns = (spec: string) => { let v = nsVar.get(spec); if (!v) { v = `__depof_ns${nsVar.size}`; nsVar.set(spec, v); head.push(`const ${v} = __depof_import(${JSON.stringify(spec)});`); } return v; };
  const getter = (name: string, expr: string) => getters.push(`__depof_export(${JSON.stringify(name)}, () => ${expr});`);
  const nameOf = (n: Node | undefined) => (n ? (n['type'] === 'Literal' ? String(n['value']) : String(n['name'])) : '');
  const declNames = (decl: Node): string[] => {
    if (decl.type === 'VariableDeclaration') { const out: string[] = []; for (const d of decl['declarations'] as Node[]) collectPattern(d['id'] as Node, out); return out; }
    return decl['id'] ? [String((decl['id'] as Node)['name'])] : [];
  };
  for (const st of ast.body) {
    if (st.type === 'ImportDeclaration') {
      const v = ns(String((st['source'] as Node)['value']));
      const parts: string[] = [];
      for (const sp of st['specifiers'] as Node[]) {
        const local = String((sp['local'] as Node)['name']);
        if (sp.type === 'ImportDefaultSpecifier') parts.push(`const ${local} = ${v}.default;`);
        else if (sp.type === 'ImportNamespaceSpecifier') parts.push(`const ${local} = ${v};`);
        else parts.push(`const ${local} = ${v}[${JSON.stringify(nameOf(sp['imported'] as Node))}];`);
      }
      head.push(...parts);
      edits.push({ start: st.start, end: st.end, text: '' });
    } else if (st.type === 'ExportNamedDeclaration') {
      const decl = st['declaration'] as Node | null;
      if (decl) { for (const n of declNames(decl)) getter(n, n); edits.push({ start: st.start, end: decl.start, text: '' }); continue; }
      const src = st['source'] as Node | null;
      const v = src ? ns(String(src['value'])) : null;
      for (const sp of st['specifiers'] as Node[]) {
        const local = nameOf(sp['local'] as Node); const exported = nameOf(sp['exported'] as Node);
        getter(exported, v ? `${v}[${JSON.stringify(local)}]` : local);
      }
      edits.push({ start: st.start, end: st.end, text: '' });
    } else if (st.type === 'ExportDefaultDeclaration') {
      const decl = st['declaration'] as Node;
      if ((decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') && decl['id']) { getter('default', String((decl['id'] as Node)['name'])); edits.push({ start: st.start, end: decl.start, text: '' }); }
      else { getter('default', '__depof_default'); edits.push({ start: st.start, end: decl.start, text: 'const __depof_default = ' }); if (decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') edits.push({ start: decl.end, end: decl.end, text: ';' }); }
    } else if (st.type === 'ExportAllDeclaration') {
      const v = ns(String((st['source'] as Node)['value']));
      const exported = st['exported'] as Node | null;
      if (exported) getter(nameOf(exported), v); else getters.push(`__depof_export_all(${v});`);
      edits.push({ start: st.start, end: st.end, text: '' });
    }
  }
  let isAsync = false;
  walkScoped(ast, (n, inFunction) => {
    if (n.type === 'MetaProperty' && (n['meta'] as Node)['name'] === 'import') edits.push({ start: n.start, end: n.end, text: '__depof_meta' });
    if (n.type === 'ImportExpression') edits.push({ start: n.start, end: (n['source'] as Node).start, text: '__depof_dynamic_import(' });
    if (!inFunction && (n.type === 'AwaitExpression' || (n.type === 'ForOfStatement' && n['await']))) isAsync = true;
  });
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let body = code;
  for (const e of edits) body = body.slice(0, e.start) + e.text + body.slice(e.end);
  return { code: `${head.join("\n")}\n${getters.join("\n")}\n${body}`, isAsync };
}
function collectPattern(p: Node | null, out: string[]) {
  if (!p) return;
  if (p.type === 'Identifier') out.push(String(p['name']));
  else if (p.type === 'ObjectPattern') for (const prop of p['properties'] as Node[]) collectPattern((prop.type === 'RestElement' ? prop['argument'] : prop['value']) as Node, out);
  else if (p.type === 'ArrayPattern') for (const el of p['elements'] as (Node | null)[]) collectPattern(el, out);
  else if (p.type === 'RestElement') collectPattern(p['argument'] as Node, out);
  else if (p.type === 'AssignmentPattern') collectPattern(p['left'] as Node, out);
}
function walkScoped(node: unknown, visit: (n: Node, inFunction: boolean) => void, inFunction = false) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) walkScoped(n, visit, inFunction); return; }
  const n = node as Node;
  const isFn = /Function/.test(String(n.type)) || n.type === 'StaticBlock';
  if (typeof n.type === 'string') visit(n, inFunction);
  for (const k in n) if (k !== 'loc') { const v = n[k]; if (v && typeof v === 'object') walkScoped(v, visit, inFunction || isFn); }
}

class ExitSignal { constructor(public code: number) {} }

// ---------- node ----------
export async function runNode(ctx: RuntimeCtx, args: string[], stdin: string | null, binLabel?: string): Promise<Out> {
  const first = args[0];
  if (!args.length) return { out: 'node: el modo interactivo (REPL) no está disponible. Usa node archivo.js, node -e "código" o node -p "expresión".\n', code: 1 };
  if (first === '-v' || first === '--version') return { out: NODE_VERSION + '\n', code: 0 };
  if (first === '-h' || first === '--help') return { out: 'Uso: node [-e código | -p expresión | archivo.js] [argumentos]\nnode integrado de depof (intérprete JavaScript en el servidor del MCP).\n', code: 0 };
  let i = 0; let code: string | null = null; let print = false; let entryFile: string | null = null;
  while (i < args.length) {
    const a = args[i]!;
    if (a === '-e' || a === '--eval' || a === '-p' || a === '--print') { code = args[i + 1] ?? ''; print = a === '-p' || a === '--print'; i += 2; break; }
    if (a === '--') { i++; continue; }
    if (a.startsWith('-')) { i++; continue; } // opciones como --watch, --experimental-… se ignoran
    entryFile = a; i++; break;
  }
  const scriptArgs = args.slice(i);
  currentCwd = '/' + ctx.cwd;
  const projectDir = ctx.cwd;
  const loader = new Loader(ctx.fs, projectDir);
  let entryId: string;
  if (code !== null) {
    const virtual = (ctx.cwd ? ctx.cwd + '/' : '') + '[eval]';
    const a = analyze(print ? `(${code})` : code, false);
    const rec: ModRec = { id: 'file:' + virtual, kind: a.esm ? 'esm' : 'cjs', code: print ? `module.exports = (${code})` : code, filename: '/' + virtual, deps: new Map() };
    loader.mods.set(rec.id, rec);
    for (const s of a.specs) { try { rec.deps.set(s, loader.resolve(s, rec.id)); } catch { /* informado al ejecutar */ } }
    entryId = rec.id;
    for (const d of rec.deps.values()) await loader.load(d).catch(e => { throw e; });
  } else if (/^https?:\/\//.test(entryFile!)) {
    // Programa de un paquete npm (npx / scripts de package.json): se carga desde esm.sh.
    entryId = 'url:' + entryFile!;
    try { await loader.load(entryId); } catch (e) { return { out: `${e instanceof Error ? e.message : String(e)}\n`, code: 1 }; }
  } else {
    const file = loader.resolveFile(pathModule.resolve(currentCwd, entryFile!));
    if (!file) return { out: `node:internal/modules/cjs/loader\n  throw err;\nError: Cannot find module '${pathModule.resolve(currentCwd, entryFile!)}'\n  code: 'MODULE_NOT_FOUND'\n`, code: 1 };
    entryId = 'file:' + file;
    try { await loader.load(entryId); } catch (e) { return { out: `${e instanceof Error ? e.message : String(e)}\n`, code: 1 }; }
  }
  try { for (const rec of [...loader.mods.values()]) for (const d of rec.deps.values()) await loader.load(d); }
  catch (e) { return { out: `${e instanceof Error ? e.message : String(e)}\n`, code: 1 }; }

  let out = '';
  const write = (s: string) => { if (out.length < MAX_OUT) out += s; };
  let exitCode = 0; let exited = false;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let timerSeq = 0; let inflight = 0;
  const intervals = new Set<number>();
  const reportError = (e: unknown) => { if (e instanceof ExitSignal) return; write(formatUncaught(e)); exitCode = 1; exited = true; clearAll(); };
  const clearAll = () => { for (const [, t] of timers) { clearTimeout(t); clearInterval(t); } timers.clear(); intervals.clear(); };
  const guard = (fn: (...a: unknown[]) => unknown, a: unknown[]) => { if (exited) return; try { fn(...a); } catch (e) { reportError(e); } };
  const sTimeout = (fn: (...a: unknown[]) => unknown, ms = 0, ...a: unknown[]) => { const id = ++timerSeq; timers.set(id, setTimeout(() => { timers.delete(id); guard(fn, a); }, Math.min(Number(ms) || 0, RUN_TIMEOUT_MS))); return id; };
  const sInterval = (fn: (...a: unknown[]) => unknown, ms = 0, ...a: unknown[]) => { const id = ++timerSeq; intervals.add(id); timers.set(id, setInterval(() => guard(fn, a), Math.max(Number(ms) || 0, 1))); return id; };
  const sClear = (id: unknown) => { const t = timers.get(id as number); if (t !== undefined) { clearTimeout(t); clearInterval(t); timers.delete(id as number); intervals.delete(id as number); } };
  const trackedFetch = async (...a: Parameters<typeof fetch>) => { inflight++; try { return await fetch(...a); } finally { inflight--; } };

  const consoleShim = {
    log: (...a: unknown[]) => write(format(...a) + '\n'), info: (...a: unknown[]) => write(format(...a) + '\n'), debug: (...a: unknown[]) => write(format(...a) + '\n'),
    error: (...a: unknown[]) => write(format(...a) + '\n'), warn: (...a: unknown[]) => write(format(...a) + '\n'), trace: (...a: unknown[]) => write('Trace: ' + format(...a) + '\n'),
    dir: (v: unknown) => write(inspect(v, {}, new Set(), 0, false) + '\n'),
    table: (v: unknown) => write(inspect(v, {}, new Set(), 0, false) + '\n'),
    assert: (c: unknown, ...a: unknown[]) => { if (!c) write('Assertion failed' + (a.length ? ': ' + format(...a) : '') + '\n'); },
    time: () => {}, timeEnd: () => {}, timeLog: () => {}, group: () => {}, groupEnd: () => {}, count: () => {}, clear: () => {},
  };
  const stdinText = stdin ?? '';
  const processShim: Record<string, unknown> = {
    argv: ['/usr/local/bin/node', entryFile ? (/^https?:/.test(entryFile) ? '/node_modules/.bin/' + (binLabel ?? 'bin') : pathModule.resolve(currentCwd, entryFile)) : '[eval]', ...scriptArgs], argv0: 'node', execArgv: [],
    env: { NODE_ENV: 'development', HOME: '/', PATH: '/usr/local/bin:/usr/bin:/bin', PWD: currentCwd, USER: 'depof' },
    platform: 'linux', arch: 'x64', version: NODE_VERSION, versions: { node: NODE_VERSION.slice(1), v8: '11.3', npm: NPM_VERSION }, pid: 42, ppid: 1, title: 'node', release: { name: 'node' },
    cwd: () => currentCwd, chdir: (d: string) => { const p = toSpacePath(d); if (!ctx.fs.isDir(p)) throw codeError(`ENOENT: no such file or directory, chdir '${d}'`, 'ENOENT'); currentCwd = '/' + p; },
    exit: (c?: number) => { exitCode = Number(c ?? processShim['exitCode'] ?? 0) || 0; exited = true; clearAll(); throw new ExitSignal(exitCode); },
    exitCode: undefined, nextTick: (fn: (...a: unknown[]) => void, ...a: unknown[]) => queueMicrotask(() => guard(fn as (...x: unknown[]) => unknown, a)),
    hrtime: Object.assign((prev?: [number, number]) => { const t = performance.now(); const s = Math.floor(t / 1000); const ns = Math.floor((t % 1000) * 1e6); return prev ? [s - prev[0], ns - prev[1]] : [s, ns]; }, { bigint: () => BigInt(Math.floor(performance.now() * 1e6)) }),
    uptime: () => performance.now() / 1000, memoryUsage: () => ({ rss: 30e6, heapTotal: 20e6, heapUsed: 10e6, external: 0, arrayBuffers: 0 }),
    stdout: streamShim(write, { isTTY: false, columns: 80, fd: 1 }), stderr: streamShim(write, { isTTY: false, fd: 2 }),
    stdin: (() => {
      let consumed = false;
      const st: Record<string, unknown> = { isTTY: false, fd: 0, readable: true };
      const on = (ev: string, fn: (d?: string) => void) => {
        if (ev === 'data' && stdinText) sTimeout(() => fn(stdinText));
        if (ev === 'readable') sTimeout(() => fn());
        if (ev === 'end' || ev === 'close') sTimeout(() => fn(), 1);
        return st;
      };
      Object.assign(st, { on, once: on, addListener: on, off: () => st, removeListener: () => st, removeAllListeners: () => st, setEncoding: () => st, resume: () => st, pause: () => st, unref: () => st, ref: () => st, setRawMode: () => st,
        read: () => { if (consumed || !stdinText) return null; consumed = true; return stdinText; },
        pipe: (dest: { write?: (s: string) => void; end?: () => void }) => { sTimeout(() => { if (stdinText) dest.write?.(stdinText); dest.end?.(); }); return dest; },
        [Symbol.asyncIterator]: async function* () { if (stdinText) yield stdinText; } });
      return st;
    })(),
    on: () => processShim, once: () => processShim, off: () => processShim, emit: () => false, emitWarning: (w: unknown) => write(`(node) Warning: ${String(w)}\n`),
  };

  const fsShim = makeFs(ctx.fs, sTimeout);
  const builtins: Record<string, unknown> = {
    fs: fsShim, 'fs/promises': fsShim.promises, path: pathModule, 'path/posix': pathModule, process: processShim, util: makeUtil(), events: makeEvents(),
    os: { EOL: '\n', platform: () => 'linux', type: () => 'Linux', arch: () => 'x64', release: () => '6.1.0', hostname: () => 'depof', homedir: () => '/', tmpdir: () => '/tmp', cpus: () => [{ model: 'depof', speed: 0, times: {} }], totalmem: () => 512e6, freemem: () => 256e6, userInfo: () => ({ username: 'depof', homedir: '/' }), networkInterfaces: () => ({}), uptime: () => 0 },
    assert: makeAssert(), 'assert/strict': makeAssert(), tty: { isatty: () => false, WriteStream: function WriteStream() { /* sin TTY */ }, ReadStream: function ReadStream() { /* sin TTY */ } }, url: { URL, URLSearchParams, fileURLToPath: (u: string | URL) => new URL(String(u)).pathname, pathToFileURL: (p: string) => new URL('file://' + pathModule.resolve(p)) },
    crypto: { randomUUID: () => crypto.randomUUID(), getRandomValues: <T extends ArrayBufferView>(a: T) => crypto.getRandomValues(a as unknown as Uint8Array) as unknown as T, randomInt: (a: number, b?: number) => { const [min, max] = b === undefined ? [0, a] : [a, b]; return min + Math.floor(Math.random() * (max - min)); }, webcrypto: crypto, subtle: crypto.subtle },
    timers: { setTimeout: sTimeout, setInterval: sInterval, clearTimeout: sClear, clearInterval: sClear, setImmediate: (fn: (...a: unknown[]) => unknown, ...a: unknown[]) => sTimeout(fn, 0, ...a) },
    'timers/promises': { setTimeout: (ms: number, v?: unknown) => new Promise(r => sTimeout(() => r(v), ms)), setImmediate: (v?: unknown) => new Promise(r => sTimeout(() => r(v), 0)) },
    readline: { createInterface: () => { const lines = stdinText.split('\n').filter((l, idx, arr) => l || idx < arr.length - 1); const rl = { on: (ev: string, fn: (l?: string) => void) => { if (ev === 'line') lines.forEach(l => sTimeout(() => fn(l))); if (ev === 'close') sTimeout(() => fn(), 1); return rl; }, question: (_q: string, fn: (a: string) => void) => { write(_q); sTimeout(() => fn(lines.shift() ?? '')); }, close: () => {}, [Symbol.asyncIterator]: async function* () { yield* lines; } }; return rl; } },
    string_decoder: { StringDecoder: class { write(b: unknown) { return String(b); } end() { return ''; } } },
    querystring: { parse: (s: string) => Object.fromEntries(new URLSearchParams(s)), stringify: (o: Record<string, string>) => new URLSearchParams(o).toString() },
    module: { createRequire: () => (s: string) => requireFrom(entryId, s), builtinModules: [...BUILTINS] },
  };
  for (const name of ['child_process', 'http', 'https', 'net', 'stream', 'zlib', 'worker_threads', 'buffer']) {
    builtins[name] = new Proxy({}, { get: (_t, prop) => { if (prop === '__esModule' || prop === 'then' || typeof prop === 'symbol') return undefined; throw new Error(`El módulo '${name}' no está disponible en el node integrado de depof (sin procesos ni servidores). Abre la terminal del espacio en depof mcp para usar node completo.`); } });
  }

  const globals = {
    console: consoleShim, process: processShim, setTimeout: sTimeout, setInterval: sInterval, clearTimeout: sClear, clearInterval: sClear,
    setImmediate: (fn: (...a: unknown[]) => unknown, ...a: unknown[]) => sTimeout(fn, 0, ...a), clearImmediate: sClear, queueMicrotask,
    fetch: trackedFetch, URL, URLSearchParams, TextEncoder, TextDecoder, structuredClone, atob, btoa, AbortController, Headers, Request, Response, crypto, performance,
  };

  const cache = new Map<string, { exports: unknown }>();
  const pendingModules: Promise<unknown>[] = [];
  const nsCache = new Map<string, Record<string, unknown>>();
  function requireFrom(fromId: string, spec: string): unknown {
    const rec = loader.mods.get(fromId);
    let id = rec?.deps.get(spec);
    if (!id) { try { id = loader.resolve(spec, fromId); } catch (e) { throw e; } }
    if (id.startsWith('url:') && !loader.mods.has(id)) throw codeError(`Cannot find module '${spec}' (los require() con nombres calculados no pueden descargar paquetes; usa un texto fijo)`, 'MODULE_NOT_FOUND');
    if (id.startsWith('file:') && !loader.mods.has(id)) throw codeError(`Cannot find module '${spec}'`, 'MODULE_NOT_FOUND');
    const m = evaluate(id);
    return loader.mods.get(id)?.kind === 'esm' ? interopDefault(m as Record<string, unknown>) : m;
  }
  // require() de un módulo ES: devuelve el export default (como los paquetes CommonJS
  // convertidos por esm.sh) pero los exports con nombre tienen prioridad: require('zod').z.
  function interopDefault(ns: Record<string, unknown>): unknown {
    const def = ns['default'];
    if (!def || (typeof def !== 'object' && typeof def !== 'function')) return ns;
    return new Proxy(def as object, {
      get: (target, prop, receiver) => (typeof prop === 'string' && prop !== 'default' && prop in ns ? ns[prop] : Reflect.get(target, prop, receiver)),
      has: (target, prop) => prop in ns || Reflect.has(target, prop),
    });
  }
  function namespaceOf(id: string): Record<string, unknown> {
    const kind = id.startsWith('builtin:') ? 'builtin' : loader.mods.get(id)?.kind;
    const v = evaluate(id);
    if (kind === 'esm') return v as Record<string, unknown>;
    let ns = nsCache.get(id);
    if (!ns) { ns = { ...(v && typeof v === 'object' ? v as Record<string, unknown> : {}), default: v }; nsCache.set(id, ns); }
    return ns;
  }
  function evaluate(id: string): unknown {
    if (id.startsWith('builtin:')) return builtins[id.slice(8)];
    const hit = cache.get(id);
    if (hit) return hit.exports;
    const rec = loader.mods.get(id);
    if (!rec) throw codeError(`Cannot find module '${id.replace(/^(file|url):/, '')}'`, 'MODULE_NOT_FOUND');
    if (rec.kind === 'json') { const v = JSON.parse(rec.code); cache.set(id, { exports: v }); return v; }
    const dirname = rec.filename.startsWith('/') ? pathModule.dirname(rec.filename) : '/';
    if (rec.kind === 'cjs') {
      const module = { exports: {} as unknown, id: rec.filename, filename: rec.filename, loaded: false, children: [], paths: [] };
      const holder = { get exports() { return module.exports; } };
      cache.set(id, holder);
      const req = Object.assign((s: string) => requireFrom(id, s), { resolve: (s: string) => (rec.deps.get(s) ?? loader.resolve(s, id)).replace(/^file:/, '/').replace(/^(builtin|url):/, ''), cache: {}, main: undefined as unknown });
      const s = new Sval({ ecmaVer: 'latest', sourceType: 'script', sandBox: true });
      s.import({ ...globals, __depof_cjs: { module, require: req, filename: rec.filename, dirname } });
      s.run(`(function (exports, require, module, __filename, __dirname, global) {\n${rec.code}\n}).call(__depof_cjs.module.exports, __depof_cjs.module.exports, __depof_cjs.require, __depof_cjs.module, __depof_cjs.filename, __depof_cjs.dirname, globalThis);`);
      module.loaded = true;
      return module.exports;
    }
    // Módulo ES: se transforma en el cuerpo de una función (imports/exports → llamadas) y se
    // ejecuta como script, así los errores salen y el orden es el mismo que en node.
    let transformed: EsmOut;
    try { transformed = esmToFunctionBody(rec.code); }
    catch (e) { const err = new SyntaxError(`${rec.filename}: ${e instanceof Error ? e.message : String(e)}`); throw err; }
    const nsObj: Record<string, unknown> = Object.create(null);
    Object.defineProperty(nsObj, Symbol.toStringTag, { value: 'Module' });
    cache.set(id, { exports: nsObj });
    const helpers = {
      import: (spec: string) => { const dep = rec.deps.get(spec) ?? loader.resolve(spec, id); if (!dep.startsWith('builtin:') && !loader.mods.has(dep)) throw codeError(`Cannot find module '${spec}'`, 'MODULE_NOT_FOUND'); return namespaceOf(dep); },
      export: (name: string, get: () => unknown) => { Object.defineProperty(nsObj, name, { enumerable: true, configurable: true, get }); },
      exportAll: (from: Record<string, unknown>) => { for (const k of Object.keys(from)) if (k !== 'default' && !(k in nsObj)) Object.defineProperty(nsObj, k, { enumerable: true, configurable: true, get: () => from[k] }); },
      dynamicImport: async (spec: string) => { const dep = rec.deps.get(spec) ?? loader.resolve(String(spec), id); await loader.load(dep); for (const r of [...loader.mods.values()]) for (const d of r.deps.values()) await loader.load(d); return namespaceOf(dep); },
      meta: { url: rec.filename.startsWith('/') ? 'file://' + rec.filename : rec.filename, dirname, filename: rec.filename, resolve: (x: string) => x },
      require: (x: string) => requireFrom(id, x),
    };
    const s = new Sval({ ecmaVer: 'latest', sourceType: 'script', sandBox: true });
    s.import({ ...globals, __depof_esm: helpers });
    const fnHead = `(${transformed.isAsync ? 'async ' : ''}function (__depof_import, __depof_export, __depof_export_all, __depof_dynamic_import, __depof_meta, require, __filename, __dirname) {\n'use strict';\n`;
    s.run(`exports.result = ${fnHead}{\n${transformed.code}\n}\n})(__depof_esm.import, __depof_esm.export, __depof_esm.exportAll, __depof_esm.dynamicImport, __depof_esm.meta, __depof_esm.require, __depof_esm.meta.filename, __depof_esm.meta.dirname);`);
    const result = (s.exports as { result?: unknown }).result;
    if (result instanceof Promise) pendingModules.push(result);
    return nsObj;
  }

  const started = Date.now();
  try {
    const result = evaluate(entryId);
    for (const pm of pendingModules) { inflight++; pm.then(() => { inflight--; }, e => { inflight--; reportError(e); }); }
    if (print) {
      let v = (result as unknown);
      if (v instanceof Promise) v = await v;
      write(inspect(v) + '\n');
    }
  } catch (e) { if (!(e instanceof ExitSignal)) { write(formatUncaught(e)); exitCode = 1; } exited = true; clearAll(); }

  // Espera a que terminen los temporizadores, las promesas y los fetch pendientes.
  let idleRounds = 0;
  while (!exited && Date.now() - started < RUN_TIMEOUT_MS) {
    await new Promise(r => setTimeout(r, timers.size || inflight ? 10 : 0));
    if (timers.size === intervals.size && intervals.size === 0 && inflight === 0) { if (++idleRounds >= 3) break; } else idleRounds = 0;
  }
  if (!exited && (timers.size || inflight)) { clearAll(); write(`\n(node integrado: el programa se detuvo tras ${RUN_TIMEOUT_MS / 1000} s; los servidores y procesos que no terminan no están disponibles aquí)\n`); exitCode = exitCode || 124; }
  if (!exited && typeof processShim['exitCode'] === 'number') exitCode = processShim['exitCode'] as number;
  return { out, code: exitCode };
}

function formatUncaught(e: unknown) {
  if (e instanceof Error) {
    const err = e as Error & { code?: string };
    return `Uncaught ${err.name}: ${err.message}${err.code ? `\n  code: '${err.code}'` : ''}\n`;
  }
  return `Uncaught ${inspect(e, {}, new Set(), 0, false)}\n`;
}

function makeFs(fs: Vfs, sTimeout: (fn: (...a: unknown[]) => unknown, ms?: number, ...a: unknown[]) => number) {
  const enoent = (op: string, p: string) => codeError(`ENOENT: no such file or directory, ${op} '${p}'`, 'ENOENT');
  const text = (d: unknown) => typeof d === 'string' ? d : d instanceof Uint8Array ? new TextDecoder().decode(d) : String(d);
  const api = {
    existsSync: (p: string) => { const s = toSpacePath(p); return s === '' || fs.read(s) !== undefined || fs.isDir(s); },
    readFileSync: (p: string, _o?: unknown) => { const s = toSpacePath(p); const c = fs.read(s); if (c === undefined) throw fs.isDir(s) ? codeError(`EISDIR: illegal operation on a directory, read`, 'EISDIR') : enoent('open', String(p)); return c; },
    writeFileSync: (p: string, d: unknown) => { fs.write(toSpacePath(p), text(d)); },
    appendFileSync: (p: string, d: unknown) => { const s = toSpacePath(p); fs.write(s, (fs.read(s) ?? '') + text(d)); },
    readdirSync: (p: string, o?: { withFileTypes?: boolean }) => {
      const s = toSpacePath(p); if (!fs.isDir(s)) throw fs.read(s) !== undefined ? codeError(`ENOTDIR: not a directory, scandir '${p}'`, 'ENOTDIR') : enoent('scandir', String(p));
      const entries = fs.list(s);
      return o?.withFileTypes ? entries.map(e => ({ name: e.name, isFile: () => !e.dir, isDirectory: () => e.dir, isSymbolicLink: () => false })) : entries.map(e => e.name);
    },
    mkdirSync: (p: string, o?: { recursive?: boolean }) => { const s = toSpacePath(p); if (fs.isDir(s)) { if (o?.recursive) return undefined; throw codeError(`EEXIST: file already exists, mkdir '${p}'`, 'EEXIST'); } fs.mkdir(s); return undefined; },
    unlinkSync: (p: string) => { const s = toSpacePath(p); if (fs.read(s) === undefined) throw enoent('unlink', String(p)); fs.remove(s); },
    rmSync: (p: string, o?: { recursive?: boolean; force?: boolean }) => {
      const s = toSpacePath(p);
      if (fs.read(s) !== undefined) { fs.remove(s); return; }
      if (fs.isDir(s) && s) { if (!o?.recursive) throw codeError(`ERR_FS_EISDIR: Path is a directory: rm returned EISDIR (is a directory) ${p}`, 'ERR_FS_EISDIR'); const rmDir = (d: string) => { for (const e of fs.list(d)) { const c = d + '/' + e.name; if (e.dir) rmDir(c); else fs.remove(c); } }; rmDir(s); return; }
      if (!o?.force) throw enoent('rm', String(p));
    },
    renameSync: (a: string, b: string) => { const sa = toSpacePath(a); const c = fs.read(sa); if (c === undefined) throw enoent('rename', String(a)); fs.write(toSpacePath(b), c); fs.remove(sa); },
    copyFileSync: (a: string, b: string) => { const c = fs.read(toSpacePath(a)); if (c === undefined) throw enoent('copyfile', String(a)); fs.write(toSpacePath(b), c); },
    statSync: (p: string, o?: { throwIfNoEntry?: boolean }) => {
      const s = toSpacePath(p); const c = fs.read(s); const dir = s === '' || fs.isDir(s);
      if (c === undefined && !dir) { if (o?.throwIfNoEntry === false) return undefined; throw enoent('stat', String(p)); }
      const now = new Date();
      return { size: c?.length ?? 0, isFile: () => c !== undefined, isDirectory: () => dir && c === undefined, isSymbolicLink: () => false, mtime: now, ctime: now, atime: now, birthtime: now, mtimeMs: now.getTime(), mode: dir ? 0o40755 : 0o100644 };
    },
    accessSync: (p: string) => { if (!(api['existsSync'] as (p: string) => boolean)(p)) throw enoent('access', String(p)); },
    constants: { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 },
  } as Record<string, unknown>;
  api['lstatSync'] = api['statSync'];
  api['rmdirSync'] = (p: string, o?: { recursive?: boolean }) => (api['rmSync'] as (p: string, o: unknown) => void)(p, { recursive: o?.recursive ?? true });
  const promises: Record<string, unknown> = {};
  const map: Record<string, string> = { readFile: 'readFileSync', writeFile: 'writeFileSync', appendFile: 'appendFileSync', readdir: 'readdirSync', mkdir: 'mkdirSync', unlink: 'unlinkSync', rm: 'rmSync', rmdir: 'rmdirSync', rename: 'renameSync', copyFile: 'copyFileSync', stat: 'statSync', lstat: 'lstatSync', access: 'accessSync' };
  for (const [name, sync] of Object.entries(map)) {
    const f = api[sync] as (...a: unknown[]) => unknown;
    promises[name] = async (...a: unknown[]) => f(...a);
    api[name] = (...a: unknown[]) => { const cb = a.pop(); if (typeof cb !== 'function') throw new TypeError('The "cb" argument must be of type function'); let r: unknown; let err: unknown = null; try { r = f(...a); } catch (e) { err = e; } sTimeout(() => (cb as (e: unknown, r?: unknown) => void)(err, r)); };
  }
  api['exists'] = (p: string, cb: (v: boolean) => void) => sTimeout(() => cb((api['existsSync'] as (p: string) => boolean)(p)));
  promises['constants'] = api['constants'];
  api['promises'] = promises;
  return api as Record<string, unknown> & { promises: Record<string, unknown> };
}

function makeUtil() {
  return {
    format, inspect: (v: unknown, o?: { depth?: number }) => inspect(v, o ?? {}, new Set(), 0, false), isDeepStrictEqual: (a: unknown, b: unknown) => deepEqual(a, b),
    promisify: (fn: (...a: unknown[]) => void) => (...a: unknown[]) => new Promise((res, rej) => fn(...a, (e: unknown, v: unknown) => e ? rej(e) : res(v))),
    inherits: (c: { prototype: object }, p: { prototype: object }) => { Object.setPrototypeOf(c.prototype, p.prototype); },
    deprecate: <T>(fn: T) => fn, types: { isPromise: (v: unknown) => v instanceof Promise, isDate: (v: unknown) => v instanceof Date, isRegExp: (v: unknown) => v instanceof RegExp },
    TextEncoder, TextDecoder, styleText: (_s: unknown, t: string) => t,
  };
}
function makeEvents() {
  class EventEmitter {
    private l = new Map<string | symbol, ((...a: unknown[]) => void)[]>();
    on(e: string | symbol, f: (...a: unknown[]) => void) { this.l.set(e, [...(this.l.get(e) ?? []), f]); return this; }
    addListener(e: string | symbol, f: (...a: unknown[]) => void) { return this.on(e, f); }
    prependListener(e: string | symbol, f: (...a: unknown[]) => void) { this.l.set(e, [f, ...(this.l.get(e) ?? [])]); return this; }
    once(e: string | symbol, f: (...a: unknown[]) => void) { const w = (...a: unknown[]) => { this.off(e, w); f(...a); }; return this.on(e, w); }
    off(e: string | symbol, f: (...a: unknown[]) => void) { this.l.set(e, (this.l.get(e) ?? []).filter(x => x !== f)); return this; }
    removeListener(e: string | symbol, f: (...a: unknown[]) => void) { return this.off(e, f); }
    removeAllListeners(e?: string | symbol) { if (e === undefined) this.l.clear(); else this.l.delete(e); return this; }
    emit(e: string | symbol, ...a: unknown[]) { const fs = this.l.get(e) ?? []; if (e === 'error' && !fs.length) throw a[0]; for (const f of [...fs]) f.apply(this, a); return fs.length > 0; }
    listenerCount(e: string | symbol) { return (this.l.get(e) ?? []).length; }
    listeners(e: string | symbol) { return [...(this.l.get(e) ?? [])]; }
    eventNames() { return [...this.l.keys()]; }
    setMaxListeners() { return this; }
  }
  const once = (em: EventEmitter, e: string) => new Promise(r => em.once(e, (...a: unknown[]) => r(a)));
  return Object.assign(EventEmitter, { EventEmitter, default: EventEmitter, once });
}
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && deepEqual(v, b.get(k)));
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every(v => b.has(v));
  const ka = Object.keys(a); const kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
function makeAssert() {
  class AssertionError extends Error { code = 'ERR_ASSERTION'; constructor(m: string) { super(m); this.name = 'AssertionError'; } }
  const fail = (m: unknown, def: string) => { if (m instanceof Error) throw m; throw new AssertionError(typeof m === 'string' ? m : def); };
  const assert = (v: unknown, m?: unknown) => { if (!v) fail(m, `The expression evaluated to a falsy value:\n\n  assert(${inspect(v, {}, new Set(), 0, false)})\n`); };
  const show = (v: unknown) => inspect(v, {}, new Set(), 0, false);
  return Object.assign(assert, {
    ok: assert, AssertionError, fail: (m?: string) => fail(m, 'Failed'),
    equal: (a: unknown, b: unknown, m?: unknown) => { if (a != b) fail(m, `${show(a)} == ${show(b)}`); },
    notEqual: (a: unknown, b: unknown, m?: unknown) => { if (a == b) fail(m, `${show(a)} != ${show(b)}`); },
    strictEqual: (a: unknown, b: unknown, m?: unknown) => { if (!Object.is(a, b)) fail(m, `Expected values to be strictly equal:\n\n${show(a)} !== ${show(b)}\n`); },
    notStrictEqual: (a: unknown, b: unknown, m?: unknown) => { if (Object.is(a, b)) fail(m, `Expected "actual" to be strictly unequal to: ${show(b)}`); },
    deepEqual: (a: unknown, b: unknown, m?: unknown) => { if (!deepEqual(a, b)) fail(m, `Expected values to be loosely deep-equal:\n\n${show(a)}\n\nshould loosely deep-equal\n\n${show(b)}`); },
    deepStrictEqual: (a: unknown, b: unknown, m?: unknown) => { if (!deepEqual(a, b)) fail(m, `Expected values to be strictly deep-equal:\n${show(a)}\n\n${show(b)}`); },
    notDeepStrictEqual: (a: unknown, b: unknown, m?: unknown) => { if (deepEqual(a, b)) fail(m, 'Expected "actual" not to be strictly deep-equal to "expected"'); },
    throws: (fn: () => unknown, _e?: unknown, m?: unknown) => { try { fn(); } catch { return; } fail(typeof _e === 'string' ? _e : m, 'Missing expected exception.'); },
    doesNotThrow: (fn: () => unknown) => { fn(); },
    rejects: async (p: Promise<unknown> | (() => Promise<unknown>)) => { try { await (typeof p === 'function' ? p() : p); } catch { return; } fail(undefined, 'Missing expected rejection.'); },
    match: (s: string, re: RegExp, m?: unknown) => { if (!re.test(s)) fail(m, `The input did not match the regular expression ${re}. Input:\n\n${show(s)}\n`); },
    strict: undefined as unknown,
  });
}

// ---------- npm / pnpm / yarn ----------
const NPM_NOTE = 'nota: npm integrado de depof — las dependencias se guardan en package.json (sin carpeta node_modules); node y la vista previa las cargan desde esm.sh con esa versión.';

export async function runNpm(ctx: RuntimeCtx, tool: 'npm' | 'pnpm' | 'yarn', argsIn: string[]): Promise<Out> {
  const args = [...argsIn];
  let sub = args.shift() ?? (tool === 'yarn' ? 'install' : '');
  if (sub === '-v' || sub === '--version' || sub === 'version' && tool !== 'npm' && !args.length) return { out: (tool === 'npm' ? NPM_VERSION : tool === 'pnpm' ? '9.15.0' : '1.22.22') + '\n', code: 0 };
  if (!sub || sub === 'help' || sub === '-h' || sub === '--help') return { out: `Uso: ${tool} <comando>\nComandos integrados: init, install|i|add [paquetes] [-D], uninstall|remove|rm, ls, view|info <paquete> [campo], search <texto>, run <script>, start, test, outdated, -v\n${NPM_NOTE}\n`, code: 0 };
  const aliases: Record<string, string> = { i: 'install', add: 'install', ci: 'install', isntall: 'install', in: 'install', remove: 'uninstall', rm: 'uninstall', un: 'uninstall', r: 'uninstall', unlink: 'uninstall', list: 'ls', la: 'ls', ll: 'ls', info: 'view', show: 'view', v: 'view', s: 'search', find: 'search', 'run-script': 'run', t: 'test', create: 'init' };
  sub = aliases[sub] ?? sub;
  if (tool === 'yarn' && !['install', 'uninstall', 'ls', 'view', 'search', 'run', 'init', 'start', 'test', 'outdated'].includes(sub)) { args.unshift(sub); sub = 'run'; }
  if (tool === 'pnpm' && sub === 'exec') return npx(args, ctx);
  const flagsSet = new Set(args.filter(a => a.startsWith('-')));
  const positional = args.filter(a => !a.startsWith('-'));
  const fs = ctx.fs;
  const t0 = Date.now();
  const took = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
  try {
    switch (sub) {
      case 'init': {
        const path = (ctx.cwd ? ctx.cwd + '/' : '') + 'package.json';
        if (fs.read(path) !== undefined && !flagsSet.has('-y') && !flagsSet.has('--yes')) return { out: `package.json ya existe en /${ctx.cwd}. Usa ${tool} init -y para mantenerlo.\n`, code: 0 };
        const existing = fs.read(path) !== undefined ? readPkg(fs, path) : {};
        const name = (ctx.cwd.split('/').pop() || 'mi-proyecto').toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
        const pkg: Pkg = { name, version: '1.0.0', description: '', main: 'index.js', scripts: { test: 'echo "Error: no test specified" && exit 1' }, keywords: [], author: '', license: 'ISC', ...existing };
        writePkg(fs, path, pkg);
        return { out: `Wrote to /${path}:\n\n${JSON.stringify(pkg, null, 2)}\n\n`, code: 0 };
      }
      case 'install': {
        const dev = flagsSet.has('-D') || flagsSet.has('--save-dev') || flagsSet.has('--dev');
        const exact = flagsSet.has('-E') || flagsSet.has('--save-exact') || flagsSet.has('--exact');
        if (flagsSet.has('-g') || flagsSet.has('--global')) return { out: `${tool} error: la instalación global (-g) no está disponible en el npm integrado. Usa el paquete desde tu código o un script de package.json.\n`, code: 1 };
        let pkgPath = findPkg(fs, ctx.cwd);
        if (!positional.length) {
          if (!pkgPath) return { out: `npm error code ENOENT\nnpm error enoent No se encontró package.json en /${ctx.cwd}. Crea uno con ${tool} init -y.\n`, code: 1 };
          const pkg = readPkg(fs, pkgPath);
          const all = { ...pkg.dependencies, ...pkg.devDependencies };
          const names = Object.keys(all);
          const resolved = await Promise.all(names.map(async n => { const r = all[n]!; return /^(npm:|file:|git|http|link:|workspace:)/.test(r) ? `${n}@${r}` : `${n}@${await resolveVersion(n, r)}`; }));
          return { out: `${resolved.length ? resolved.map(r => `+ ${r}`).join('\n') + '\n\n' : ''}${names.length ? `added ${names.length} package${names.length === 1 ? '' : 's'}, and audited ${names.length + 1} packages in ${took()}` : `up to date, audited 1 package in ${took()}`}\n\nfound 0 vulnerabilities\n${NPM_NOTE}\n`, code: 0 };
        }
        const results: { name: string; version: string; save: string }[] = [];
        for (const spec of positional) {
          const { name, range } = splitSpec(spec);
          const version = await resolveVersion(name, range);
          const isTag = !semver.validRange(range) || range === 'latest';
          results.push({ name, version, save: exact ? version : isTag || /^[\^~=v]?\d+(\.\d+|\.x|\.\*){0,2}$/.test(range) ? `^${version}` : range });
        }
        if (!pkgPath) { pkgPath = (ctx.cwd ? ctx.cwd + '/' : '') + 'package.json'; writePkg(fs, pkgPath, {}); }
        const pkg = readPkg(fs, pkgPath);
        const field = dev ? 'devDependencies' : 'dependencies';
        const other = dev ? 'dependencies' : 'devDependencies';
        const deps = { ...(pkg[field] as Record<string, string> | undefined) };
        for (const r of results) { deps[r.name] = r.save; if (pkg[other]) delete (pkg[other] as Record<string, string>)[r.name]; }
        pkg[field] = Object.fromEntries(Object.entries(deps).sort(([a], [b]) => a.localeCompare(b)));
        writePkg(fs, pkgPath, pkg);
        return { out: `${results.map(r => `+ ${r.name}@${r.version}`).join('\n')}\n\nadded ${results.length} package${results.length === 1 ? '' : 's'} in ${took()}\n\nfound 0 vulnerabilities\n${NPM_NOTE}\n`, code: 0 };
      }
      case 'uninstall': {
        const pkgPath = findPkg(fs, ctx.cwd);
        if (!pkgPath) return { out: 'npm error No se encontró package.json.\n', code: 1 };
        const pkg = readPkg(fs, pkgPath);
        let removed = 0;
        for (const n of positional.map(p => splitSpec(p).name)) for (const f of ['dependencies', 'devDependencies'] as const) if (pkg[f]?.[n] !== undefined) { delete pkg[f]![n]; removed++; }
        writePkg(fs, pkgPath, pkg);
        return { out: `${removed ? `removed ${removed} package${removed === 1 ? '' : 's'}` : 'up to date'}, audited 1 package in ${took()}\n\nfound 0 vulnerabilities\n`, code: 0 };
      }
      case 'ls': {
        const pkgPath = findPkg(fs, ctx.cwd);
        if (!pkgPath) return { out: `/${ctx.cwd}\n└── (empty)\n`, code: 0 };
        const pkg = readPkg(fs, pkgPath);
        const all = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies });
        return { out: `${pkg.name ?? 'proyecto'}@${pkg.version ?? '0.0.0'} /${pathModule.dirname('/' + pkgPath).slice(1)}\n${all.length ? all.map(([n, v], i) => `${i === all.length - 1 ? '└──' : '├──'} ${n}@${v}`).join('\n') : '└── (empty)'}\n`, code: 0 };
      }
      case 'view': {
        const spec = positional[0];
        if (!spec) return { out: 'npm error Uso: npm view <paquete>[@versión] [campo]\n', code: 1 };
        const { name, range } = splitSpec(spec);
        const doc = await fetchPackument(name, true);
        const version = await resolveVersion(name, range);
        const field = positional[1];
        if (field === 'versions') return { out: inspect(Object.keys(doc.versions)) + '\n', code: 0 };
        if (field === 'version') return { out: version + '\n', code: 0 };
        const man = doc.versions[version] as Record<string, unknown> | undefined;
        if (field) { const v = field.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], field === 'dist-tags' ? doc : man ?? doc); return { out: (v === undefined ? '' : typeof v === 'string' ? v : inspect(v)) + '\n', code: 0 }; }
        const deps = Object.keys((man?.['dependencies'] as Record<string, string> | undefined) ?? {});
        return { out: `\n${name}@${version} | ${String(man?.['license'] ?? '')} | deps: ${deps.length} | versions: ${Object.keys(doc.versions).length}\n${String(man?.['description'] ?? doc.description ?? '')}\n${man?.['homepage'] ? String(man['homepage']) + '\n' : ''}\ndist-tags:\n${Object.entries(doc['dist-tags']).map(([k, v]) => `${k}: ${v}`).join('  ')}\n${deps.length ? `\ndependencies:\n${deps.slice(0, 30).join(', ')}\n` : ''}`, code: 0 };
      }
      case 'search': {
        const q = positional.join(' ');
        if (!q) return { out: 'npm error Uso: npm search <texto>\n', code: 1 };
        const res = await fetch(`${REGISTRY}-/v1/search?size=10&text=${encodeURIComponent(q)}`);
        if (!res.ok) throw new Error(`npm error ${res.status} al buscar en npm.`);
        const data = await res.json() as { objects: { package: { name: string; version: string; description?: string } }[] };
        return { out: data.objects.length ? `NAME | VERSION | DESCRIPTION\n${data.objects.map(o => `${o.package.name} | ${o.package.version} | ${(o.package.description ?? '').slice(0, 80)}`).join('\n')}\n` : `No se encontraron paquetes para "${q}".\n`, code: 0 };
      }
      case 'outdated': {
        const pkgPath = findPkg(fs, ctx.cwd);
        if (!pkgPath) return { out: '', code: 0 };
        const pkg = readPkg(fs, pkgPath);
        const rows: string[] = [];
        for (const [n, r] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
          if (!semver.validRange(r)) continue;
          const doc = await fetchPackument(n);
          const latest = doc['dist-tags']['latest'] ?? '';
          const wanted = semver.maxSatisfying(Object.keys(doc.versions), r) ?? '';
          if (latest && !semver.satisfies(latest, r)) rows.push(`${n}  ${r}  ${wanted}  ${latest}`);
        }
        return { out: rows.length ? `Package  Range  Wanted  Latest\n${rows.join('\n')}\n` : '', code: rows.length ? 1 : 0 };
      }
      case 'run': case 'start': case 'test': case 'restart': case 'stop': {
        const script = sub === 'run' ? positional[0] : sub;
        const extra = (() => { const i = args.indexOf('--'); return i >= 0 ? args.slice(i + 1) : sub === 'run' ? positional.slice(1) : positional; })();
        const pkgPath = findPkg(fs, ctx.cwd);
        const pkg = pkgPath ? readPkg(fs, pkgPath) : {};
        const scripts = pkg.scripts ?? {};
        if (!script) return { out: Object.keys(scripts).length ? `Scripts disponibles en ${pkg.name ?? 'el proyecto'}:\n${Object.entries(scripts).map(([k, v]) => `  ${k}\n    ${v}`).join('\n')}\n` : 'No hay scripts en package.json.\n', code: 0 };
        let cmd = scripts[script];
        if (!cmd && script === 'start' && fs.read(((pkgPath ? pathModule.dirname('/' + pkgPath).slice(1) : ctx.cwd) ? (pkgPath ? pathModule.dirname('/' + pkgPath).slice(1) : ctx.cwd) + '/' : '') + 'server.js') !== undefined) cmd = 'node server.js';
        if (!cmd) return { out: script === 'test' ? 'npm error Missing script: "test"\n' : `npm error Missing script: "${script}"\n\nnpm error To see a list of scripts, run:\nnpm error   npm run\n`, code: 1 };
        const dir = pkgPath ? pathModule.dirname('/' + pkgPath).slice(1) : ctx.cwd;
        const full = extra.length ? `${cmd} ${extra.map(a => `'${a.replace(/'/g, "'\\''")}'`).join(' ')}` : cmd;
        let out = `\n> ${pkg.name ?? 'proyecto'}@${pkg.version ?? '0.0.0'} ${script}\n> ${full}\n\n`;
        const pre = scripts['pre' + script];
        if (pre) { const r = await ctx.exec(pre, dir); out += r.out; if (r.code) return { out, code: r.code }; }
        const r = await ctx.exec(full, dir);
        out += r.out;
        const post = scripts['post' + script];
        if (!r.code && post) { const p = await ctx.exec(post, dir); out += p.out; return { out, code: p.code }; }
        return { out, code: r.code };
      }
      case 'exec': case 'x': return npx(args, ctx);
      case 'cache': case 'audit': case 'fund': case 'prune': case 'dedupe': case 'update': case 'up': case 'upgrade':
        return { out: sub === 'audit' ? 'found 0 vulnerabilities\n' : `${tool} ${sub}: nada que hacer (npm integrado).\n`, code: 0 };
      case 'config': case 'set': case 'get': return { out: `${tool} config no se puede cambiar en el npm integrado.\n`, code: 0 };
      case 'version': return { out: inspect({ [readPkgSafe(fs, findPkg(fs, ctx.cwd) ?? '').name ?? 'proyecto']: readPkgSafe(fs, findPkg(fs, ctx.cwd) ?? '').version ?? '0.0.0', npm: NPM_VERSION, node: NODE_VERSION.slice(1) }) + '\n', code: 0 };
      case 'publish': case 'login': case 'adduser': case 'whoami': case 'link':
        return { out: `${tool} ${sub}: no disponible en el npm integrado de depof (no hay cuentas de npm).\n`, code: 1 };
      default:
        return { out: `${tool} error: comando desconocido "${sub}". Escribe ${tool} help.\n`, code: 1 };
    }
  } catch (e) {
    return { out: (e instanceof Error ? e.message : String(e)) + '\n', code: 1 };
  }
}

type BinManifest = { name: string; version: string; bin?: string | Record<string, string> };

/** Busca qué paquete y archivo ejecutar para un comando (npx cowsay, tsc, prettier…). */
export async function resolveBin(fs: Vfs, cwd: string, command: string, pkgSpec?: string): Promise<{ url: string; file: string; label: string; name: string; version: string } | null> {
  const deps = depsOf(fs, cwd);
  const candidates: { name: string; range: string }[] = [];
  if (pkgSpec) candidates.push(splitSpec(pkgSpec));
  else {
    // Primero los paquetes del proyecto que declaran ese comando; luego un paquete con el mismo nombre.
    for (const [name, range] of Object.entries(deps)) candidates.push({ name, range });
    candidates.push(splitSpec(command));
  }
  for (const c of candidates) {
    if (!validName(c.name)) continue;
    const range = pkgSpec ? c.range : deps[c.name] ?? c.range;
    let version: string; let doc: Packument;
    try { version = await resolveVersion(c.name, /^(npm:|file:|git|http|link:|workspace:)/.test(range) ? 'latest' : range); doc = await fetchPackument(c.name); }
    catch (e) { if (pkgSpec || c.name === command) throw e; continue; }
    const man = doc.versions[version] as BinManifest | undefined;
    const bin = man?.bin;
    if (!bin) { if (pkgSpec || c.name === command) return null; continue; }
    const unscoped = c.name.replace(/^@[^/]+\//, '');
    let file: string | undefined;
    if (typeof bin === 'string') { if (pkgSpec || unscoped === command || c.name === command) file = bin; }
    else file = bin[command] ?? (pkgSpec || c.name === command ? bin[unscoped] ?? (Object.keys(bin).length === 1 ? Object.values(bin)[0] : undefined) : undefined);
    if (!file) continue;
    const clean = file.replace(/^\.\//, '');
    return { url: `${ESM_CDN}${c.name}@${version}/${clean}?target=node`, file: clean, label: typeof bin === 'string' ? unscoped : (Object.entries(bin).find(([, v]) => v === file)?.[0] ?? command), name: c.name, version };
  }
  return null;
}

/** Ejecuta el programa de un paquete npm con el node integrado. */
const PKG_MAX_FILES = 600;
const PKG_MAX_BYTES = 6_000_000;
const PKG_FILE_MAX = 1_500_000;
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|wasm|node|woff2?|ttf|eot|otf|mp[34]|zip|gz|tgz|br|pdf|exe|dll|so|dylib)$/i;
const pkgFilesCache = new Map<string, Map<string, string>>();

/** Descarga los archivos de texto de un paquete (como haría npm en node_modules), con límites. */
async function fetchPackageFiles(name: string, version: string): Promise<Map<string, string>> {
  const key = `${name}@${version}`;
  const cached = pkgFilesCache.get(key); if (cached) return cached;
  const res = await fetch(`https://data.jsdelivr.com/v1/packages/npm/${name}@${version}?structure=flat`);
  if (!res.ok) throw new Error(`No se pudo leer la lista de archivos de ${key} (HTTP ${res.status}).`);
  const data = await res.json() as { files?: { name: string; size: number }[] };
  // Primero package.json y el código; luego los demás archivos (datos, plantillas…) hasta el límite.
  const rank = (n: string) => /^\/package\.json$/.test(n) ? 0 : /\/(tests?|__tests__|docs?|examples?|fixtures|benchmarks?|importable-[^/]+)\//i.test(n) ? 3 : /\.(c|m)?js$|\.json$|\/bin\/[^/.]+$/.test(n) ? 1 : 2;
  const all = (data.files ?? []).filter(f => !BINARY_EXT.test(f.name) && f.size <= PKG_FILE_MAX && !/\.(map|d\.ts|d\.mts|d\.cts|md)$/i.test(f.name)).sort((a, b) => rank(a.name) - rank(b.name) || a.name.split('/').length - b.name.split('/').length);
  const list: { name: string; size: number }[] = []; let total = 0;
  for (const f of all) { if (list.length >= PKG_MAX_FILES || total + f.size > PKG_MAX_BYTES) { if (rank(f.name) === 0) throw new Error(`${key} es demasiado grande para el node integrado. Necesita node completo (WebContainer).`); continue; } list.push(f); total += f.size; }
  const files = new Map<string, string>();
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const f = list[i++]!;
      let r = await fetch(`https://cdn.jsdelivr.net/npm/${name}@${version}${f.name}`);
      if (r.status >= 500) r = await fetch(`https://cdn.jsdelivr.net/npm/${name}@${version}${f.name}`);
      if (r.ok) files.set(f.name.slice(1), await r.text());
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  if (pkgFilesCache.size > 20) pkgFilesCache.clear();
  pkgFilesCache.set(key, files);
  return files;
}

/** Sistema de archivos del espacio + node_modules/<paquete> de solo lectura (no se guarda en el espacio). */
function withPackage(base: Vfs, name: string, files: Map<string, string>): Vfs {
  const root = `node_modules/${name}`;
  const inPkg = (p: string) => p === root || p.startsWith(root + '/');
  const rel = (p: string) => p.slice(root.length + 1);
  const dirs = new Set<string>(['node_modules', ...(name.includes('/') ? ['node_modules/' + name.split('/')[0]] : []), root]);
  for (const f of files.keys()) { const parts = f.split('/'); for (let k = 1; k < parts.length; k++) dirs.add(root + '/' + parts.slice(0, k).join('/')); }
  return {
    read: p => inPkg(p) ? files.get(rel(p)) : base.read(p),
    write: (p, c) => { if (inPkg(p)) files.set(rel(p), c); else base.write(p, c); },
    remove: p => { if (!inPkg(p)) base.remove(p); },
    isDir: p => dirs.has(p) || base.isDir(p),
    mkdir: p => { if (p.startsWith('node_modules')) dirs.add(p); else base.mkdir(p); },
    list: d => {
      if (!dirs.has(d)) return base.list(d);
      const prefix = d + '/'; const seen = new Map<string, boolean>();
      for (const x of dirs) if (x.startsWith(prefix) && !x.slice(prefix.length).includes('/')) seen.set(x.slice(prefix.length), true);
      if (inPkg(d) || d === root) for (const f of files.keys()) { const full = root + '/' + f; if (full.startsWith(prefix) && !full.slice(prefix.length).includes('/')) seen.set(full.slice(prefix.length), false); }
      const out = [...seen].map(([n, dir]) => ({ name: n, dir }));
      if (base.isDir(d)) for (const e of base.list(d)) if (!seen.has(e.name)) out.push(e);
      return out.sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}

export async function runBin(ctx: RuntimeCtx, command: string, args: string[], stdin: string | null, pkgSpec?: string): Promise<Out | null> {
  const found = await resolveBin(ctx.fs, ctx.cwd, command, pkgSpec);
  if (!found) return null;
  // Se ejecuta con los archivos originales del paquete, para que pueda leer sus propios datos (plantillas, fuentes…).
  const files = await fetchPackageFiles(found.name, found.version);
  const fs = withPackage(ctx.fs, found.name, files);
  return runNode({ ...ctx, fs }, ['/node_modules/' + found.name + '/' + found.file, ...args], stdin, found.label);
}

const NPX_LIMIT = 'Nota: el node integrado no abre servidores ni procesos; programas como vite dev, next dev o create-react-app necesitan node completo (WebContainer).';

export async function npx(args: string[], ctx?: RuntimeCtx, stdin: string | null = null): Promise<Out> {
  const rest = [...args];
  let pkgSpec: string | undefined;
  while (rest.length && rest[0]!.startsWith('-')) {
    const flag = rest.shift()!;
    if (flag === '-p' || flag === '--package') pkgSpec = rest.shift();
    else if (flag.startsWith('--package=')) pkgSpec = flag.slice(10);
    // -y, --yes, --no-install… no cambian nada aquí
  }
  if (rest[0] === '--') rest.shift();
  const first = rest.shift();
  if (!first) return { out: 'Uso: npx <paquete>[@versión] [argumentos]\n', code: 1 };
  if (!ctx) return { out: `npx ${first}: no disponible en este contexto.\n`, code: 1 };
  const { name } = splitSpec(first);
  const command = name.replace(/^@[^/]+\//, '');
  if (/^(vite|next|nuxt|astro|webpack(-dev-server|-cli)?|create-[\w-]+|@angular\/cli|ng|nodemon|serve|http-server|live-server|ts-node|tsx|esbuild|playwright|puppeteer)$/.test(name) || /^create-/.test(command))
    return { out: `npx ${first}: este programa levanta servidores, crea procesos o usa binarios nativos, así que necesita node completo. Abre la terminal del espacio en https://depofmcp.lovable.app (botón Terminal) y el MCP lo enviará allí automáticamente.\n`, code: 1 };
  try {
    const r = await runBin(ctx, pkgSpec ? first : command, rest, stdin, pkgSpec ?? (first.includes('@', 1) || first.startsWith('@') ? first : undefined));
    if (!r) return { out: `npx ${first}: el paquete no tiene un programa ejecutable (campo "bin" en su package.json).\n`, code: 1 };
    if (r.code && /no está disponible en el node integrado|servidores y procesos/.test(r.out)) r.out += NPX_LIMIT + '\n';
    return r;
  } catch (e) {
    return { out: (e instanceof Error ? e.message : String(e)) + '\n', code: 1 };
  }
}
