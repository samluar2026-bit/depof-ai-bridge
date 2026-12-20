// Next.js para espacios de depof: crea la estructura en el espacio y la «compila» (revisión estática)
// antes de «Publicar con servidor». Sigue lo que hace depof: su vista previa ejecuta Next.js 12.1.6
// con Nodebox y «Publicar con servidor» sube el proyecto a GitHub y lo despliega en Vercel.
import { compileFiles } from './compile.server';

export type NextFile = { path: string; content: string };
export type NextMode = 'vista_previa' | 'moderno';

export const PREVIEW_NEXT_VERSION = '12.1.6';
export const PUBLISH_MAX_FILES = 40;
export const PUBLISH_MAX_BYTES = 8 * 1024 * 1024;

const ENTRY = /^(app|src\/app|pages|src\/pages)\/(page|index)\.(tsx|ts|jsx|js)$/;
const CODE = /\.(js|jsx|ts|tsx|mjs|cjs)$/i;

type Manifest = { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string> };

export function readManifest(files: NextFile[]): { manifest: Manifest | null; error?: string } {
  const file = files.find(f => f.path === 'package.json');
  if (!file) return { manifest: null };
  try { return { manifest: JSON.parse(file.content) as Manifest }; } catch (e) { return { manifest: null, error: `package.json no es JSON válido: ${e instanceof Error ? e.message : String(e)}` }; }
}

export function nextVersion(files: NextFile[]): string | null {
  const { manifest } = readManifest(files);
  const v = manifest?.dependencies?.['next'] ?? manifest?.devDependencies?.['next'];
  return typeof v === 'string' ? v : null;
}

export function isNextProject(files: NextFile[]) {
  return !!nextVersion(files) && files.some(f => ENTRY.test(f.path));
}

function json(value: unknown) { return JSON.stringify(value, null, 2) + '\n'; }

function slug(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'depof-nextjs';
}

/** Archivos de un proyecto Next.js nuevo. No incluye los que ya existen en el espacio. */
export function scaffoldNextProject(spaceName: string, existing: NextFile[], mode: NextMode, legacyHtml: string | null): NextFile[] {
  const title = spaceName.trim() || 'Mi web';
  const has = new Set(existing.map(f => f.path));
  const out: NextFile[] = [];
  const add = (path: string, content: string) => { if (!has.has(path)) out.push({ path, content }); };
  const legacy = legacyHtml ? 'web-original.html' : null;
  if (legacy && legacyHtml) add(`public/${legacy}`, legacyHtml);

  if (mode === 'vista_previa') {
    add('package.json', json({
      name: slug(title), private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: PREVIEW_NEXT_VERSION, react: '18.2.0', 'react-dom': '18.2.0' },
    }));
    add('next.config.js', '/** @type {import("next").NextConfig} */\nmodule.exports = { reactStrictMode: true };\n');
    add('pages/_app.js', "import '../styles/globals.css';\n\nexport default function App({ Component, pageProps }) {\n  return <Component {...pageProps} />;\n}\n");
    add('styles/globals.css', 'html, body { margin: 0; padding: 0; font-family: system-ui, sans-serif; background: #0b1020; color: #e6edf3; }\n* { box-sizing: border-box; }\na { color: #3ddc84; }\n');
    add('pages/api/hola.js', "// Ruta de servidor real: se ejecuta en Node (vista previa de depof y Vercel).\nexport default function handler(req, res) {\n  res.status(200).json({ ok: true, mensaje: 'Hola desde el servidor de Next.js', hora: new Date().toISOString(), metodo: req.method });\n}\n");
    add('pages/index.js', legacy
      ? `import Head from 'next/head';\n\nexport default function Home() {\n  return (\n    <>\n      <Head><title>${JSON.stringify(title).slice(1, -1)}</title></Head>\n      <iframe title="Web" src="/${legacy}" style={{ display: 'block', width: '100%', height: '100vh', border: 0 }} />\n    </>\n  );\n}\n`
      : `import Head from 'next/head';\nimport { useEffect, useState } from 'react';\n\nexport default function Home() {\n  const [api, setApi] = useState(null);\n  useEffect(() => { fetch('/api/hola').then(r => r.json()).then(setApi).catch(() => setApi({ ok: false })); }, []);\n  return (\n    <main style={{ maxWidth: 720, margin: '0 auto', padding: '48px 20px' }}>\n      <Head><title>${JSON.stringify(title).slice(1, -1)}</title></Head>\n      <h1>${JSON.stringify(title).slice(1, -1)}</h1>\n      <p>Proyecto Next.js creado en depof. Edita <code>pages/index.js</code>.</p>\n      <p>Servidor: {api ? (api.ok ? api.mensaje : 'sin respuesta') : 'cargando…'}</p>\n    </main>\n  );\n}\n`);
  } else {
    add('package.json', json({
      name: slug(title), private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: '15.5.9', react: '19.1.0', 'react-dom': '19.1.0' },
      devDependencies: { '@types/node': '^22.0.0', '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0', typescript: '^5.8.0' },
    }));
    add('next.config.mjs', '/** @type {import("next").NextConfig} */\nconst nextConfig = {};\nexport default nextConfig;\n');
    add('tsconfig.json', json({ compilerOptions: { target: 'ES2017', lib: ['dom', 'dom.iterable', 'esnext'], allowJs: true, skipLibCheck: true, strict: false, noEmit: true, esModuleInterop: true, module: 'esnext', moduleResolution: 'bundler', resolveJsonModule: true, isolatedModules: true, jsx: 'preserve', incremental: true, plugins: [{ name: 'next' }] }, include: ['next-env.d.ts', '.next/types/**/*.ts', '**/*.ts', '**/*.tsx'], exclude: ['node_modules'] }));
    add('next-env.d.ts', '/// <reference types="next" />\n/// <reference types="next/image-types/global" />\n');
    add('app/globals.css', 'html, body { margin: 0; padding: 0; font-family: system-ui, sans-serif; background: #0b1020; color: #e6edf3; }\n* { box-sizing: border-box; }\n');
    add('app/layout.tsx', `import type { Metadata } from 'next';\nimport type { ReactNode } from 'react';\nimport './globals.css';\n\nexport const metadata: Metadata = { title: ${JSON.stringify(title)} };\n\nexport default function RootLayout({ children }: { children: ReactNode }) {\n  return <html lang="es"><body>{children}</body></html>;\n}\n`);
    add('app/api/hola/route.ts', "// Ruta de servidor real (se ejecuta en Vercel).\nexport async function GET() {\n  return Response.json({ ok: true, mensaje: 'Hola desde el servidor de Next.js', hora: new Date().toISOString() });\n}\n");
    add('app/page.tsx', legacy
      ? `export default function Home() {\n  return <iframe title="Web" src="/${legacy}" style={{ display: 'block', width: '100%', height: '100vh', border: 0 }} />;\n}\n`
      : `export default function Home() {\n  return (\n    <main style={{ maxWidth: 720, margin: '0 auto', padding: '48px 20px' }}>\n      <h1>${JSON.stringify(title).slice(1, -1)}</h1>\n      <p>Proyecto Next.js creado en depof. Edita <code>app/page.tsx</code>. La API está en <code>/api/hola</code>.</p>\n    </main>\n  );\n}\n`);
  }
  return out;
}

export type NextCompileResult = {
  passed: boolean;
  is_nextjs: boolean;
  next_version: string | null;
  router: 'app' | 'pages' | 'ambos' | null;
  vista_previa_depof: boolean;
  listo_para_publicar: boolean;
  files: number;
  bytes: number;
  errors: string[];
  warnings: string[];
  routes: string[];
};

function resolveImport(from: string, spec: string, paths: Set<string>): boolean {
  const base = spec.startsWith('@/') ? spec.slice(2) : (() => {
    const parts = from.split('/').slice(0, -1);
    for (const p of spec.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p); }
    return parts.join('/');
  })();
  const candidates = [base, ...['.js', '.jsx', '.ts', '.tsx', '.mjs', '.css', '.json', '.module.css'].map(e => base + e), ...['js', 'jsx', 'ts', 'tsx'].map(e => `${base}/index.${e}`)];
  if (spec.startsWith('@/')) candidates.push(...candidates.map(c => `src/${c}`));
  return candidates.some(c => paths.has(c));
}

/** Revisión de un proyecto Next.js del espacio: estructura, package.json, sintaxis, imports y límites de publicación. */
export function compileNextProject(files: NextFile[]): NextCompileResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const paths = new Set(files.map(f => f.path));
  const { manifest, error: manifestError } = readManifest(files);
  if (manifestError) errors.push(manifestError);
  else if (!manifest) errors.push('Falta package.json. Usa copila_nextjs con action=crear para generar el proyecto Next.js.');
  const version = nextVersion(files);
  if (manifest && !version) errors.push('package.json no tiene la dependencia "next".');
  if (manifest && !manifest.dependencies?.['react']) errors.push('package.json no tiene la dependencia "react".');
  if (manifest && !manifest.dependencies?.['react-dom']) errors.push('package.json no tiene la dependencia "react-dom".');
  if (manifest && manifest.scripts && typeof manifest.scripts['build'] === 'string' && !/next\s+build/.test(manifest.scripts['build'])) warnings.push(`El script build es "${manifest.scripts['build']}"; Vercel espera "next build".`);
  const tsconfig = files.find(f => f.path === 'tsconfig.json');
  if (tsconfig) { try { JSON.parse(tsconfig.content); } catch (e) { errors.push(`tsconfig.json no es JSON válido: ${e instanceof Error ? e.message : String(e)}`); } }

  const appDir = files.some(f => /^(src\/)?app\//.test(f.path) && CODE.test(f.path));
  const pagesDir = files.some(f => /^(src\/)?pages\//.test(f.path) && CODE.test(f.path));
  const router = appDir && pagesDir ? 'ambos' : appDir ? 'app' : pagesDir ? 'pages' : null;
  if (!files.some(f => ENTRY.test(f.path))) errors.push('No hay página de inicio: falta app/page.tsx (App Router) o pages/index.js (Pages Router).');
  if (appDir && !files.some(f => /^(src\/)?app\/layout\.(tsx|ts|jsx|js)$/.test(f.path))) errors.push('El App Router necesita app/layout.tsx con <html> y <body>.');

  const routes: string[] = [];
  for (const f of files) {
    let m = /^(?:src\/)?pages\/(.+)\.(?:tsx|ts|jsx|js)$/.exec(f.path);
    if (m?.[1] && !/^_(app|document|error)$/.test(m[1])) routes.push('/' + m[1].replace(/(^|\/)index$/, '').replace(/^\/$/, ''));
    m = /^(?:src\/)?app\/(?:(.*)\/)?(page|route)\.(?:tsx|ts|jsx|js)$/.exec(f.path);
    if (m) routes.push('/' + (m[1] ?? '').split('/').filter(s => !/^\(.*\)$/.test(s)).join('/') + (m[2] === 'route' ? ' (API)' : ''));
  }
  for (const r of routes) {
    const clean = r.replace(' (API)', '').replace(/^\//, '');
    if (clean && (paths.has(`public/${clean}`) || paths.has(`public/${clean}.html`))) errors.push(`Conflicto: la ruta /${clean} existe como página y como archivo en public/.`);
  }
  if (paths.has('public/index.html') && routes.includes('/')) errors.push('public/index.html choca con la página de inicio; renómbralo (por ejemplo public/web-original.html).');

  const code = files.filter(f => CODE.test(f.path) && !f.path.startsWith('public/') && !f.path.endsWith('.d.ts'));
  // Next.js permite JSX en .js: se revisan como .jsx y se informa con la ruta real.
  const syntax = compileFiles(code.map(f => ({ path: /\.(js|mjs|cjs)$/i.test(f.path) ? `${f.path}\u0000.jsx` : f.path, content: f.content })));
  if (code.length) errors.push(...syntax.errors.map(e => e.replace(/\u0000\.jsx/g, '')));
  const cssCheck = compileFiles(files.filter(f => /\.css$/i.test(f.path)));
  if (cssCheck.checked) errors.push(...cssCheck.errors);

  const HOOK = /\b(useState|useEffect|useReducer|useRef|useLayoutEffect|useContext)\s*\(/;
  for (const f of code) {
    if (appDir && /^(src\/)?app\//.test(f.path) && HOOK.test(f.content) && !/^\s*(['"])use client\1/.test(f.content)) errors.push(`${f.path}: usa hooks de React pero no empieza con "use client".`);
    if (/^(src\/)?pages\/api\//.test(f.path) && !/export\s+default/.test(f.content)) errors.push(`${f.path}: una ruta API de pages/api necesita "export default function handler(req, res)".`);
    if (/^(src\/)?app\/.*\/route\.(t|j)sx?$/.test(f.path) && !/export\s+(async\s+)?(function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/.test(f.content)) errors.push(`${f.path}: un route handler debe exportar GET, POST, PUT, PATCH o DELETE.`);
    if (ENTRY.test(f.path) && !/export\s+default/.test(f.content)) errors.push(`${f.path}: la página necesita "export default".`);
    for (const m of f.content.matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|^\s*import\s*)['"]([^'"]+)['"]/gm)) {
      const spec = m[1];
      if (!spec) continue;
      if (spec.startsWith('.') || spec.startsWith('@/')) {
        if (!resolveImport(f.path, spec, paths)) errors.push(`${f.path}: no se encuentra el import "${spec}".`);
      } else if (manifest) {
        const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : (spec.split('/')[0] ?? spec);
        const builtins = ['react', 'react-dom', 'next', 'fs', 'path', 'crypto', 'url', 'os', 'stream', 'util', 'http', 'https', 'buffer', 'events', 'zlib'];
        if (!builtins.includes(pkg) && !pkg.startsWith('node:') && !manifest.dependencies?.[pkg] && !manifest.devDependencies?.[pkg]) errors.push(`${f.path}: importa "${pkg}" pero no está en package.json.`);
      }
    }
    if (/process\.env\.[A-Z0-9_]*(SECRET|SERVICE_ROLE|PRIVATE)/.test(f.content) && /^\s*(['"])use client\1/.test(f.content)) warnings.push(`${f.path}: lee una variable secreta en un componente de cliente.`);
  }
  if (files.some(f => /(^|\/)\.env/.test(f.path))) warnings.push('Hay archivos .env en el espacio; los espacios públicos son visibles: no pongas secretos ahí.');

  const previewOk = !!version && /^(\^|~|>=)?12\.1\.6$/.test(version.trim());
  if (version && !previewOk) warnings.push(`Next.js ${version}: la vista previa de depof solo ejecuta Next.js ${PREVIEW_NEXT_VERSION}; se verá al publicar con servidor (Vercel).`);
  if (router === 'app' && previewOk) errors.push('Next.js 12.1.6 no tiene App Router: usa pages/ o cambia a Next.js 15 (modo moderno).');

  const publishFiles = files.filter(f => !(f.path.startsWith('public/assets/') && f.content.startsWith('data:image/')));
  const bytes = publishFiles.reduce((s, f) => s + new TextEncoder().encode(f.content).length, 0);
  if (publishFiles.length > PUBLISH_MAX_FILES) errors.push(`«Publicar con servidor» admite como máximo ${PUBLISH_MAX_FILES} archivos y el espacio tiene ${publishFiles.length}.`);
  if (bytes > PUBLISH_MAX_BYTES) errors.push('Los archivos superan el límite de 8 MB de «Publicar con servidor».');

  const isNext = !!version && files.some(f => ENTRY.test(f.path));
  const unique = [...new Set(errors)];
  return { passed: unique.length === 0, is_nextjs: isNext, next_version: version, router, vista_previa_depof: previewOk && router !== 'app', listo_para_publicar: unique.length === 0 && isNext, files: publishFiles.length, bytes, errors: unique.slice(0, 100), warnings: [...new Set(warnings)], routes: [...new Set(routes)].sort() };
}
