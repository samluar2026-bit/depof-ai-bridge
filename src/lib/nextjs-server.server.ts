import { DEPOF_FILE_MAX_BYTES, utf8Bytes } from './depof-limits';
import { z } from 'zod';
import { supabaseAnon } from './mcp/supabase';
import { getSpace, getSpaceRoles, loadSpaceSources, createFile } from './depof.server';
import { buildPreview } from './space-preview/preview';
import { compileNextProject, isNextProject, scaffoldNextProject, type NextMode } from './depof-nextjs';
import { callDepofServerFn, DEPOF_SERVER_FNS } from './depof-serverfn.server';

async function requireEditor(spaceId: string, userName: string) {
  const space = await getSpace(spaceId);
  const roles = await getSpaceRoles([spaceId], userName);
  const role = roles[spaceId] ?? 'visitor';
  if (role === 'visitor') throw new Error(`«${userName}» no es el dueño ni un colaborador aprobado de «${space.name}». Envía una solicitud con solitudades_spaces y espera a que el dueño la acepte.`);
  return { space, role };
}

export async function compileNextSpace(spaceId: string) {
  const space = await getSpace(spaceId);
  const files = await loadSpaceSources(spaceId, false);
  const result = compileNextProject(files);
  return {
    space_id: space.id, space_name: space.name, ...result,
    siguiente_paso: !result.is_nextjs
      ? 'El espacio aún no es un proyecto Next.js: llama a copila_nextjs con action=crear (pide user_name).'
      : result.passed ? 'Listo. Si el usuario lo pide, publica con publicar_con_servidor.' : 'Corrige los errores con edit_file y vuelve a compilar.',
  };
}

export async function createNextInSpace(spaceId: string, userName: string, mode: NextMode, keepHtml: boolean) {
  const { space } = await requireEditor(spaceId, userName);
  const files = await loadSpaceSources(spaceId, false);
  if (isNextProject(files)) return { space_id: spaceId, created: [], already_nextjs: true, compile: compileNextProject(files), message: 'Este espacio ya es un proyecto Next.js; no se cambió nada.' };
  if (files.some(f => f.path === 'package.json')) throw new Error('El espacio ya tiene un package.json que no es de Next.js. Revísalo con read_file y añade "next", "react" y "react-dom", o bórralo antes de crear.');
  const hasHtml = files.some(f => f.path === 'index.html');
  let legacy: string | null = null;
  if (keepHtml && hasHtml) {
    legacy = buildPreview(files, undefined, { spaceId }).replace(/<script\b(?=[^>]*\bsrc=["'](?:\/|\.\/)?src\/(?:main|index)\.(?:tsx?|jsx?)["'])[^>]*>\s*<\/script>/gi, '');
    if (utf8Bytes(legacy) > DEPOF_FILE_MAX_BYTES) throw new Error('La web actual (index.html y sus archivos) supera 15 GB al empaquetarse; crea el proyecto con conservar_html=false.');
  }
  const scaffold = scaffoldNextProject(space.name, files, mode, legacy);
  const created: string[] = []; const errors: string[] = [];
  for (const f of scaffold) {
    try { await createFile(spaceId, f.path, f.content); created.push(f.path); }
    catch (e) { errors.push(`${f.path}: ${e instanceof Error ? e.message : 'no se pudo crear'}`); }
  }
  const after = await loadSpaceSources(spaceId, false);
  return {
    space_id: spaceId, space_name: space.name, mode, created, errors,
    web_anterior: legacy ? 'public/web-original.html (la página de inicio la muestra)' : null,
    compile: compileNextProject(after),
    nota: mode === 'vista_previa'
      ? 'Next.js 12.1.6 (Pages Router): se ejecuta en la vista previa de depof y se publica con servidor en Vercel. Las rutas de servidor van en pages/api/.'
      : 'Next.js 15 (App Router): la vista previa de depof no lo ejecuta; se ve al publicar con servidor en Vercel. Las rutas de servidor van en app/api/*/route.ts.',
  };
}

async function snapshot(spaceId: string) {
  const space = await getSpace(spaceId);
  const { data: members, error: mErr } = await supabaseAnon().from('members').select('user_name,status').eq('space_id', spaceId).limit(500);
  if (mErr) throw new Error('No se pudieron leer los colaboradores del espacio.');
  const files: { path: string; is_folder: boolean; content: string | null }[] = [];
  for (let offset = 0; offset < 1000; offset += 200) {
    const { data, error } = await supabaseAnon().from('files').select('path,is_folder,content').eq('space_id', spaceId).order('path').range(offset, offset + 199);
    if (error) throw new Error('No se pudieron leer los archivos del espacio.');
    const page = z.array(z.object({ path: z.string(), is_folder: z.boolean(), content: z.string().nullable() })).parse(data);
    files.push(...page);
    if (page.length < 200) break;
  }
  if (files.length > 500) throw new Error('El espacio tiene más de 500 archivos y carpetas; depof no puede publicarlo con servidor.');
  return {
    space: { id: space.id, name: space.name, owner_name: space.owner_name },
    members: z.array(z.object({ user_name: z.string(), status: z.string() })).parse(members),
    files,
  };
}

// depof compara el nombre exacto: usa el que guarda depof (dueño o colaborador) para el mismo usuario.
function canonicalName(snap: Awaited<ReturnType<typeof snapshot>>, userName: string) {
  const n = userName.trim().toLocaleLowerCase('es');
  if (snap.space.owner_name.trim().toLocaleLowerCase('es') === n) return snap.space.owner_name;
  return snap.members.find(m => m.status === 'approved' && m.user_name.trim().toLocaleLowerCase('es') === n)?.user_name ?? userName.trim();
}

export function cleanVercelName(domain: string) {
  const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.vercel\.app\/?$/, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
  if (!clean || !/^[a-z0-9]/.test(clean)) throw new Error('Indica un dominio válido, por ejemplo mi-web (quedará mi-web.vercel.app).');
  return clean;
}

function repoNameFor(spaceName: string) {
  return spaceName.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'depof-project';
}

async function statusOnce(spaceId: string, userName: string, projectId: string, startedAt: number, snap: { space: unknown; members: unknown }) {
  const r = await callDepofServerFn<{ state?: string; url?: string; errorMessage?: string; error?: string }>(DEPOF_SERVER_FNS.deploymentStatus, { spaceId, userName, projectId, startedAt, snapshot: { space: snap.space, members: snap.members } });
  if (r?.error) throw new Error(r.error);
  return r;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function describe(state: string | undefined, url: string | undefined, projectId: string, startedAt: number, extra: Record<string, unknown> = {}) {
  const link = url ? (url.startsWith('http') ? url : `https://${url}`) : null;
  if (state === 'READY' && link) return { estado: 'publicada', url: link, project_id: projectId, started_at: startedAt, ...extra, mensaje: `Vercel confirmó que la web está lista: ${link}` };
  return { estado: state === 'BUILDING' ? 'compilando' : 'pendiente', vercel_state: state ?? 'QUEUED', url: null, project_id: projectId, started_at: startedAt, ...extra, mensaje: 'Vercel aún no terminó. Llama a publicar_con_servidor con action=estado, el mismo project_id y started_at, en unos 20–30 segundos.' };
}

export async function publishWithServer(spaceId: string, userName: string, domain: string, waitSeconds: number) {
  await requireEditor(spaceId, userName);
  const projectName = cleanVercelName(domain);
  const snap = await snapshot(spaceId);
  const sourceFiles = snap.files.filter(f => !f.is_folder).map(f => ({ path: f.path, content: f.content ?? '' }));
  const check = compileNextProject(sourceFiles);
  if (!check.is_nextjs) throw new Error('El espacio aún no es un proyecto Next.js. Primero usa copila_nextjs con action=crear y después action=compilar.');
  if (!check.passed) throw new Error(`La compilación de Next.js tiene errores; corrígelos antes de publicar:\n- ${check.errors.slice(0, 20).join('\n- ')}`);
  const name = canonicalName(snap, userName);
  const startedAt = Date.now();

  const gh = await callDepofServerFn<{ repository?: string; url?: string; filesUploaded?: number; error?: string }>(DEPOF_SERVER_FNS.publishToGithub, { spaceId, userName: name, repoName: repoNameFor(snap.space.name), snapshot: snap }, 90000);
  if (gh?.error || !gh?.repository) throw new Error(`GitHub: ${gh?.error ?? 'depof no devolvió el repositorio.'}`);

  const vc = await callDepofServerFn<{ projectId?: string; projectName?: string; dashboardUrl?: string; note?: string; alreadyExists?: boolean; error?: string }>(DEPOF_SERVER_FNS.connectVercel, { spaceId, userName: name, repository: gh.repository, projectName, snapshot: { space: snap.space, members: snap.members } }, 60000);
  if (vc?.error || !vc?.projectId) throw new Error(`Vercel: ${vc?.error ?? 'depof no devolvió el proyecto de Vercel.'}`);

  const extra = { repositorio: gh.repository, archivos_subidos: gh.filesUploaded ?? null, vercel_project: vc.projectName ?? projectName, dominio_esperado: `https://${projectName}.vercel.app`, proyecto_existente: !!vc.alreadyExists };
  const deadline = Date.now() + Math.max(0, Math.min(waitSeconds, 50)) * 1000;
  let last: Awaited<ReturnType<typeof statusOnce>> | null = null;
  while (Date.now() < deadline) {
    await sleep(5000);
    last = await statusOnce(spaceId, name, vc.projectId, startedAt, snap);
    if (last.state === 'READY' && last.url) break;
    if (last.state === 'ERROR' || last.state === 'CANCELED') throw new Error(`Vercel no pudo compilar la web: ${last.errorMessage ?? last.state}. Revisa con copila_nextjs y vuelve a publicar.`);
  }
  return describe(last?.state, last?.url, vc.projectId, startedAt, extra);
}

export async function publishStatus(spaceId: string, userName: string, projectId: string, startedAt: number) {
  await requireEditor(spaceId, userName);
  const space = await getSpace(spaceId);
  const { data: members, error } = await supabaseAnon().from('members').select('user_name,status').eq('space_id', spaceId).limit(500);
  if (error) throw new Error('No se pudieron leer los colaboradores del espacio.');
  const snap = { space: { id: space.id, name: space.name, owner_name: space.owner_name }, members: z.array(z.object({ user_name: z.string(), status: z.string() })).parse(members) };
  const name = canonicalName({ ...snap, files: [] }, userName);
  const r = await statusOnce(spaceId, name, projectId, startedAt, snap);
  if (r.state === 'ERROR' || r.state === 'CANCELED') return { estado: 'error', vercel_state: r.state, project_id: projectId, mensaje: `Vercel no pudo compilar la web: ${r.errorMessage ?? r.state}.` };
  return describe(r.state, r.url, projectId, startedAt);
}
