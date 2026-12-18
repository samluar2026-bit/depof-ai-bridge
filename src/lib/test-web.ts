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
    let nodes = 0;
    let calls = 0;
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
        calls++;
        if (calls > 12) return false;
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
  const hasRunnableSource = [...byPath.keys()].some(path => /\.(jsx|tsx|py)$/i.test(path));
  const entry = (byPath.has('index.html') ? 'index.html' : htmlFiles.find(p => /(^|\/)index\.html?$/i.test(p)) ?? htmlFiles[0])
    ?? (hasRunnableSource ? '__depof_test_web_auto__.html' : undefined);
  if (!entry) return null;
  const inlined: string[] = [];
  let html = byPath.get(entry) ?? '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="root"></main></body></html>';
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
    if (/\.(jsx|tsx)$/i.test(path)) { inlined.push(path); return ''; }
    inlined.push(path);
    const type = attrValue(tag, 'type');
    const typeAttr = type ? ` type="${type}"` : '';
    return `<script${typeAttr} data-depof-file="${path}">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`;
  });
  // React JSX/TSX: runtime aislado para una entrada sencilla (App, Home, main o index).
  const reactEntries = [...byPath.entries()].filter(([path]) => /\.(jsx|tsx)$/i.test(path));
  const reactEntry = reactEntries.find(([path]) => /(^|\/)(main|index)\.(jsx|tsx)$/i.test(path))
    ?? reactEntries.find(([path]) => /(^|\/)App\.(jsx|tsx)$/i.test(path))
    ?? reactEntries[0];
  if (reactEntry) {
    const [entryPath, source] = reactEntry;
    const reactCode = source
      .replace(/^\s*import\s+(?:React\s*,\s*)?\{([^}]*)\}\s+from\s+['"]react['"];?\s*$/gm, (_match, names: string) => 'const { ' + names + ' } = React;')
      .replace(/^\s*import\s+React\s+from\s+['"]react['"];?\s*$/gm, '')
      .replace(/^\s*export\s+default\s+function\s+/gm, 'function ')
      .replace(/^\s*export\s+default\s+(?:App|[A-Za-z_$][\w$]*);?\s*$/gm, '');
    const runtime = '<div id="depof-react-root"></div>' +
      '<script>(function(){function load(urls){return new Promise(function(resolve,reject){var i=0,failures=[];function next(){if(i>=urls.length){reject(new Error("No se pudo cargar la dependencia. "+failures.join(" | ")));return;}var url=urls[i++];fetch(url,{mode:"cors",credentials:"omit",cache:"force-cache"}).then(function(response){if(!response.ok)throw Error("HTTP "+response.status);return response.text();}).then(function(code){var blob=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));var script=document.createElement("script");script.src=blob;script.onload=function(){URL.revokeObjectURL(blob);resolve();};script.onerror=function(){URL.revokeObjectURL(blob);failures.push(url+": error al ejecutar el archivo");next();};document.head.appendChild(script);}).catch(function(error){failures.push(url+": "+String(error&&error.message||error));next();});}next();});}' +
      '(async function(){try{' +
      'await load(["https://unpkg.com/react@18/umd/react.production.min.js","https://cdn.jsdelivr.net/npm/react@18/umd/react.production.min.js","https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"]);' +
      'await load(["https://unpkg.com/react-dom@18/umd/react-dom.production.min.js","https://cdn.jsdelivr.net/npm/react-dom@18/umd/react-dom.production.min.js","https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js"]);' +
      'await load(["https://unpkg.com/@babel/standalone/babel.min.js","https://cdn.jsdelivr.net/npm/@babel/standalone/babel.min.js","https://cdnjs.cloudflare.com/ajax/libs/babel-standalone/7.26.4/babel.min.js"]);' +
      'const source=' + JSON.stringify("PLACEHOLDER") + ';' +
      'const compiled=Babel.transform(source,{presets:["react"]}).code;' +
      'new Function("React","ReactDOM",compiled+";const C=typeof App!==\\"undefined\\"?App:(typeof Home!==\\"undefined\\"?Home:null);if(!C)throw new Error(\\"No se encontró App o Home\\");ReactDOM.createRoot(document.getElementById(\\"depof-react-root\\")).render(React.createElement(C));")(React,ReactDOM);' +
      '}catch(error){var out=document.createElement("pre");out.style.cssText="white-space:pre-wrap;color:#b91c1c;padding:12px";out.textContent="Error React: "+(error&&error.stack||error);document.body.appendChild(out);}})();})();</scr'+'ipt>';
    const runtimeHtml = runtime.replace('"PLACEHOLDER"', JSON.stringify(reactCode));
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, runtimeHtml + '</body>') : html + runtimeHtml;
    inlined.push(entryPath);
  }

  // Python: ejecuta el archivo principal con Pyodide y muestra stdout/stderr.
  const pythonEntry = [...byPath.entries()].find(([path]) => /(^|\/)main\.py$/i.test(path))
    ?? [...byPath.entries()].find(([path]) => /\.py$/i.test(path));
  if (pythonEntry) {
    const [pythonPath, pythonCode] = pythonEntry;
    const runtime = '<section style="margin:12px;padding:12px;border:1px solid #64748b;border-radius:8px;background:#0f172a;color:#e2e8f0;font:13px monospace"><strong>Python · ' +
      pythonPath.replace(/&/g,'&amp;').replace(/</g,'&lt;') +
      '</strong><pre id="depof-python-output" style="white-space:pre-wrap"></pre></section>' +
      '<script src="https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js"></script>' +
      '<script>(async function(){const out=document.getElementById("depof-python-output");try{const py=await loadPyodide();py.setStdout({batched:v=>{out.textContent+=v+"\\n";}});py.setStderr({batched:v=>{out.textContent+="ERROR: "+v+"\\n";}});await py.runPythonAsync(' +
      JSON.stringify(pythonCode) +
      ');if(!out.textContent)out.textContent="Python terminó sin salida.";}catch(error){out.textContent="Error Python: "+String(error?.stack||error);}})();</script>';
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, runtime + '</body>') : html + runtime;
    inlined.push(pythonPath);
  }

  const hasOtherFrameworks = [...byPath.keys()].some(path => /\.(vue|svelte)$/i.test(path));
  const note = reactEntries.length || pythonEntry || hasOtherFrameworks
    ? 'test_web ejecuta React JSX/TSX sencillo y Python mediante Pyodide dentro del iframe aislado. Los imports de módulos propios y las dependencias npm no se instalan automáticamente.' +
      (hasOtherFrameworks ? ' Los archivos Vue/Svelte siguen sin ejecutarse en esta vista.' : '')
    : null;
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
