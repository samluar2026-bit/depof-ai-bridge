import { parse } from '@babel/parser';

// JavaScript reducido a una API de pruebas. No se permite acceso al DOM,
// red, almacenamiento, navegación, funciones arbitrarias ni bucles.
export const OK = 'ok server' as const;
export const FAIL = 'fallo no server' as const;
export const MAX_SCRIPTS = 30;
export const MAX_CODE_LENGTH = 6000;
const PAGE_METHODS = new Set(['inspect','text','exists','count','click','fill','select','scroll','wait','assertText','waitForText','screenshot']);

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
  const hasReactPackage = /\"react\"\s*:/i.test(byPath.get('package.json') ?? '');
  const hasRunnableSource = [...byPath.keys()].some(path => /\.(jsx|tsx|py)$/i.test(path) || (hasReactPackage && /\.(js|ts)$/i.test(path)));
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
  // React JSX/TSX: bundlea el grafo local con esbuild-wasm y resuelve paquetes npm mediante import map.
  let dependencies: Record<string, string> = {};
  try {
    const pkg = JSON.parse(byPath.get('package.json') ?? '{}');
    dependencies = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  } catch {
    dependencies = {};
  }
  const hasReactDependency = Object.prototype.hasOwnProperty.call(dependencies, 'react');
  const reactEntries = [...byPath.entries()].filter(([path]) => /\.(jsx|tsx)$/i.test(path) || (hasReactDependency && /\.(js|ts)$/i.test(path)));
  const reactEntry = reactEntries.find(([path]) => /(^|\/)(main|index)\.(jsx|tsx|js|ts)$/i.test(path))
    ?? reactEntries.find(([path]) => /(^|\/)App\.(jsx|tsx|js|ts)$/i.test(path))
    ?? reactEntries[0];
  if (reactEntry) {
    const [entryPath] = reactEntry;
    const versionOf = (value: unknown, fallback: string) => String(value ?? '').match(/\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?/)?.[0] ?? fallback;
    const reactVersion = versionOf(dependencies.react, '18.3.1');
    const reactDomVersion = versionOf(dependencies['react-dom'], reactVersion);
    const imports: Record<string, string> = {
      react: 'https://esm.sh/react@' + reactVersion + '?dev',
      'react/': 'https://esm.sh/react@' + reactVersion + '/',
      'react-dom': 'https://esm.sh/react-dom@' + reactDomVersion + '?external=react&dev',
      'react-dom/': 'https://esm.sh/react-dom@' + reactDomVersion + '/',
      'react-dom/client': 'https://esm.sh/react-dom@' + reactDomVersion + '/client?external=react&dev',
      'react/jsx-runtime': 'https://esm.sh/react@' + reactVersion + '/jsx-runtime?dev',
      'react/jsx-dev-runtime': 'https://esm.sh/react@' + reactVersion + '/jsx-dev-runtime?dev',
    };
    for (const [name, rawVersion] of Object.entries(dependencies)) {
      if (name === 'react' || name === 'react-dom' || !/^(?:@?[a-z0-9][a-z0-9._-]*)(?:\/[a-z0-9._-]+)?$/i.test(name)) continue;
      const version = versionOf(rawVersion, 'latest');
      const encodedName = name;
      imports[name] = 'https://esm.sh/' + encodedName + '@' + version + '?external=react,react-dom&dev';
      imports[name + '/'] = 'https://esm.sh/' + encodedName + '@' + version + '/';
    }
    const importMap = '<script type="importmap">' + JSON.stringify({ imports }) + '</script>';
    if (/<head[^>]*>/i.test(html)) html = html.replace(/<head([^>]*)>/i, '<head$1>' + importMap);
    else html = importMap + html;
        const virtualFiles = Object.fromEntries([...byPath.entries()].filter(([path, content]) => /\.(?:tsx?|jsx?|json|css|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|otf)$/i.test(path) && !/(^|\/)(?:node_modules|dist|build|\.git)\//.test(path) && content.length <= 1_000_000 && !/(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock)$/i.test(path)));
    const runtime = '<div id="depof-react-root"></div>' +
      '<script src="/api/test-web/dependency/esbuild"></script>' +
      '<script type="module">(async function(){const output=document.getElementById("depof-react-root");try{' +
      'if(!window.esbuild)throw new Error("No se cargó esbuild-wasm.");' +
      'await esbuild.initialize({wasmURL:"/api/test-web/dependency/esbuild-wasm",worker:false});' +
      'const files=' + JSON.stringify(virtualFiles) + ';' +
      'function norm(p){const a=[];for(const part of p.split("/")){if(!part||part===".")continue;if(part==="..")a.pop();else a.push(part)}return a.join("/")}' +
      'function findFile(p){const candidates=[p,p+".tsx",p+".ts",p+".jsx",p+".js",p+".json",p+".css",p+"/index.tsx",p+"/index.ts",p+"/index.jsx",p+"/index.js"];for(const c of candidates)if(Object.prototype.hasOwnProperty.call(files,c))return c;return null}' +
      'const plugin={name:"depof-space-files",setup(build){build.onResolve({filter:/.*/},args=>{const spec=args.path;if(args.kind==="entry-point"){const entry=findFile(spec);if(entry)return {path:entry,namespace:"depof-space"}}if(spec.startsWith("./")||spec.startsWith("../")||spec.startsWith("@/")){const base=spec.startsWith("@/")?"src/"+spec.slice(2):norm((args.resolveDir?args.resolveDir+"/":"")+spec);const found=findFile(base);if(!found)throw new Error("No se encontró el módulo local: "+spec+" (desde "+args.importer+")");return {path:found,namespace:"depof-space"}}return {path:spec,external:true}});build.onLoad({filter:/.*/,namespace:"depof-space"},args=>{const path=args.path,content=files[path];if(typeof content!=="string")throw new Error("Archivo local no disponible: "+path);const ext=path.split(".").pop().toLowerCase();if(ext==="css"){return {contents:"const s=document.createElement(String.fromCharCode(115,116,121,108,101));s.dataset.depofFile="+JSON.stringify(path)+";s.textContent="+JSON.stringify(content)+";document.head.appendChild(s);export default s;",loader:"js",resolveDir:"/"+(path.includes("/")?path.slice(0,path.lastIndexOf("/")):"")}}const loaders={tsx:"tsx",ts:"ts",jsx:"jsx",js:"jsx",json:"json",svg:"dataurl",png:"dataurl",jpg:"dataurl",jpeg:"dataurl",gif:"dataurl",webp:"dataurl",ico:"dataurl",woff:"dataurl",woff2:"dataurl",ttf:"dataurl",otf:"dataurl",txt:"text"};return {contents:content,loader:loaders[ext]||"js",resolveDir:"/"+(path.includes("/")?path.slice(0,path.lastIndexOf("/")):"")}})}};' +
      'const result=await esbuild.build({entryPoints:[' + JSON.stringify(entryPath) + '],bundle:true,write:false,format:"esm",platform:"browser",target:"es2020",packages:"external",jsx:"automatic",sourcemap:"inline",plugins:[plugin],logLevel:"silent"});' +
      'const js=result.outputFiles.find(file=>file.path.endsWith(".js"));if(!js)throw new Error("esbuild no generó el módulo JavaScript.");' +
      'const url=URL.createObjectURL(new Blob([js.text],{type:"text/javascript"}));try{const app=await import(url);const React=await import("react");const ReactDOM=await import("react-dom/client");const Component=app.default||app.App||app.Home;if(Component&&!output.childNodes.length)ReactDOM.createRoot(output).render(React.createElement(Component));}finally{URL.revokeObjectURL(url)}' +
      '}catch(error){const box=document.createElement("pre");box.style.cssText="white-space:pre-wrap;color:#b91c1c;padding:12px;overflow-wrap:anywhere";box.textContent="Error React/build: "+String(error&&error.stack||error);output.appendChild(box);}})();</script>';
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, runtime + '</body>') : html + runtime;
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
    ? 'La vista previa compila proyectos React JSX/TSX/JavaScript/TypeScript con esbuild-wasm, resuelve imports locales y dependencias declaradas en package.json mediante esm.sh, y ejecuta CSS/HTML/JS en el iframe aislado. Python se ejecuta mediante Pyodide.' +
      (hasOtherFrameworks ? ' Los archivos Vue/Svelte todavía no se compilan automáticamente.' : '')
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
