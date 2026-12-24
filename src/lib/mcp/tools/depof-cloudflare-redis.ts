import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles, loadSpaceSources } from '../../depof.server';
import { supabaseAnon } from '../supabase';
// Mismo motor que el botón "Depof Cloudflare y Redis" del espacio en depof.
import { DNS_TYPES, EDGE_DEFAULTS, EDGE_PATH, anyEdgeOn, dnsLookup, edgeFromFiles, normalizeEdge, type EdgeConfig } from '../../depof-edge';

// Misma Edge Function que usa el panel de depof para la cuenta de Cloudflare (token solo en ese servidor).
const CF_FN = 'https://gcvxwimitqytrracyjlt.supabase.co/functions/v1/depof-cloudflare';
const DEPOF_HOST = 'depof.lovable.app';

const FEATURES = {
  cache: 'Redis · Caché: guarda la web y las respuestas GET repetidas durante cacheTtl segundos.',
  sessions: 'Redis · Sesiones: recuerda la sesión/contraseña del visitante (depof.session) durante sessionTtl minutos.',
  storage: 'Redis · Almacenamiento: window.depof.kv (get, set con ex, incr, hset, lpush, keys…).',
  cdn: 'Cloudflare · CDN: service worker con caché de imágenes, fuentes, CSS y JS.',
  protection: 'Cloudflare · Protección: escudo anti-bots en formularios y aviso anti self-XSS en la consola.',
  challenge: 'Cloudflare · Verificación: "Comprobando tu navegador…" una vez por sesión.',
  dnsPrefetch: 'Cloudflare · DNS: dns-prefetch y preconnect a los dominios externos.',
  distribution: 'Cloudflare · Distribución: carga diferida de imágenes/iframes y decodificación asíncrona.',
} as const;

async function callCloudflare(body: Record<string, unknown>) {
  const res = await fetch(CF_FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

// Igual que writeMeta de depof: .depof/edge.json se guarda directo, sin historial de versiones.
async function writeEdge(spaceId: string, config: EdgeConfig) {
  const db = supabaseAnon();
  const { data: folder } = await db.from('files').select('id').eq('space_id', spaceId).eq('path', '.depof').maybeSingle();
  if (!folder) await db.from('files').insert({ space_id: spaceId, path: '.depof', is_folder: true, content: '' });
  const content = JSON.stringify(config, null, 2);
  const { data: row } = await db.from('files').select('id').eq('space_id', spaceId).eq('path', EDGE_PATH).maybeSingle();
  const { error } = row
    ? await db.from('files').update({ content }).eq('id', row['id'])
    : await db.from('files').insert({ space_id: spaceId, path: EDGE_PATH, is_folder: false, content });
  if (error) throw new Error('No se pudo guardar la configuración de Cloudflare y Redis.');
}

const describe = (cfg: EdgeConfig) => ({
  activo: anyEdgeOn(cfg),
  funciones: Object.fromEntries(Object.entries(FEATURES).map(([k, d]) => [k, { activado: Boolean(cfg[k as keyof typeof FEATURES]), que_hace: d }])),
  cacheTtl_segundos: cfg.cacheTtl, sessionTtl_minutos: cfg.sessionTtl,
  ultima_purga: cfg.purgedAt ? new Date(cfg.purgedAt).toISOString() : null,
  cambiado_por: cfg.updatedBy ?? null, cambiado_en: cfg.updatedAt ?? null,
});

export default defineTool({
  name: 'depof_cloudflare_redis',
  title: 'Depof Cloudflare y Redis',
  description: 'Usa Depof Cloudflare y Redis, la misma función del botón "Depof Cloudflare y Redis" del espacio en depof (mismo archivo .depof/edge.json y misma Edge Function de Cloudflare). Redis: caché de la web y de consultas GET, sesiones del visitante (depof.session) y almacenamiento clave-valor (depof.kv). Cloudflare: CDN con service worker, protección de formularios, verificación de navegador, DNS prefetch y distribución de recursos, más estado de la zona, analítica de 24 h, purga de caché y consultas DNS reales a 1.1.1.1. action=ver lee la configuración (sin user_name). action=dns consulta registros DNS (sin user_name). action=configurar activa/desactiva funciones y tiempos; action=purgar_cache purga la caché de la web; action=estado_cloudflare lee la zona y la analítica. Las acciones que cambian algo piden user_name (nombre de depof). Si user_name es el DUEÑO del espacio no hace falta autorización. Si el espacio es de otra persona (espacio público ajeno, aunque seas colaborador), cambiarlo sin permiso es vandalismo: OBLIGATORIO pedir al usuario una autorización escrita y pasar su texto exacto en autorizacion_escrita; nunca la inventes. Los cambios se aplican en la web publicada /p/{dominio}, en la vista previa y al publicar con servidor.',
  inputSchema: {
    action: z.enum(['ver', 'configurar', 'purgar_cache', 'estado_cloudflare', 'dns']).describe('ver: configuración actual. configurar: cambiar funciones. purgar_cache: descartar la caché guardada. estado_cloudflare: zona, ajustes y analítica de Cloudflare. dns: consultar registros DNS.'),
    space_id: z.uuid().optional().describe('UUID del espacio de Depof. Obligatorio salvo en action=dns.'),
    user_name: z.string().trim().min(1).max(60).optional().describe('Nombre de depof de quien hace el cambio. Obligatorio en configurar, purgar_cache y estado_cloudflare.'),
    autorizacion_escrita: z.string().trim().max(500).optional().describe('Solo en espacios que NO son del user_name: texto exacto con el que el usuario autoriza el cambio.'),
    cambios: z.object({
      cache: z.boolean().optional(), cacheTtl: z.number().int().min(5).max(86400).optional().describe('Segundos (5–86400).'),
      sessions: z.boolean().optional(), sessionTtl: z.number().int().min(1).max(10080).optional().describe('Minutos (1–10080).'),
      storage: z.boolean().optional(), cdn: z.boolean().optional(), protection: z.boolean().optional(),
      challenge: z.boolean().optional(), dnsPrefetch: z.boolean().optional(), distribution: z.boolean().optional(),
    }).optional().describe('configurar: solo las funciones que cambian. Ej. {"cache":true,"cacheTtl":120,"cdn":true}.'),
    todo: z.enum(['activar', 'desactivar']).optional().describe('configurar: activa o desactiva todas las funciones a la vez (se combina con cambios).'),
    dominio: z.string().trim().min(1).max(253).optional().describe('dns: dominio a consultar (por defecto depof.lovable.app).'),
    tipo: z.enum(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'HTTPS']).default('A').describe('dns: tipo de registro.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async (args) => {
    try {
      if (args.action === 'dns') {
        const name = args.dominio ?? DEPOF_HOST;
        const r = await dnsLookup(name, args.tipo);
        return { content: [{ type: 'text', text: JSON.stringify({ dominio: name, tipo: args.tipo, estado: r.status === 0 ? 'NOERROR' : r.status === 3 ? 'NXDOMAIN (no existe)' : `código ${r.status}`, respuestas: r.answers.map((a) => ({ nombre: a.name, tipo: DNS_TYPES[a.type] ?? String(a.type), ttl: a.TTL, valor: a.data })), fuente: 'Cloudflare 1.1.1.1 (DNS sobre HTTPS)' }) }] };
      }
      if (!args.space_id) throw new Error('Falta space_id.');
      const space = await getSpace(args.space_id);
      const files = await loadSpaceSources(space.id, false);
      const cfg = edgeFromFiles(files);
      const base = { space_id: space.id, space_name: space.name, dueño: space.owner_name, web_publicada: space.domain ? `https://${DEPOF_HOST}/p/${space.domain}` : null, panel_en_depof: `https://${DEPOF_HOST}/space/${space.id}` };

      if (args.action === 'ver') return { content: [{ type: 'text', text: JSON.stringify({ ...base, ...describe(cfg) }) }] };

      const userName = args.user_name?.trim();
      if (!userName) throw new Error('Falta user_name: pide al usuario su nombre de depof.');
      const roles = await getSpaceRoles([space.id], userName);
      const role = roles[space.id] ?? 'visitor';
      if (role !== 'owner' && (args.autorizacion_escrita?.trim().length ?? 0) < 10) {
        throw new Error(`Este espacio ("${space.name}") es de ${space.owner_name}, no de ${userName}. Cambiarlo sin permiso es vandalismo: pide al usuario una autorización escrita (al menos 10 caracteres, con sus propias palabras) y pásala en autorizacion_escrita. No la inventes.`);
      }
      const extra = role === 'owner' ? {} : { autorizacion_escrita_recibida: args.autorizacion_escrita };

      if (args.action === 'configurar') {
        if (!args.cambios && !args.todo) throw new Error('Pasa cambios (por ejemplo {"cache":true}) o todo=activar/desactivar.');
        const all = args.todo ? Object.fromEntries(Object.keys(FEATURES).map((k) => [k, args.todo === 'activar'])) : {};
        const next = normalizeEdge({ ...cfg, ...all, ...(args.cambios ?? {}), updatedBy: userName, updatedAt: new Date().toISOString() });
        await writeEdge(space.id, next);
        const changed = (Object.keys(EDGE_DEFAULTS) as (keyof EdgeConfig)[]).filter((k) => k !== 'purgedAt' && cfg[k] !== next[k]).map((k) => ({ funcion: k, antes: cfg[k], ahora: next[k] }));
        return { content: [{ type: 'text', text: JSON.stringify({ ...base, guardado: true, cambios: changed, ...describe(next), ...extra, nota: 'Se aplica en la próxima carga de la web. Si la caché estaba activa, usa purgar_cache para que los visitantes vean la versión nueva.' }) }] };
      }

      if (args.action === 'purgar_cache') {
        // Igual que el botón "Purgar caché": la caché de Redis/CDN de los visitantes se descarta y, si la web pasa por la zona de Cloudflare, también se purga allí.
        const cf = await callCloudflare({ action: 'purge', spaceId: space.id, userName, host: DEPOF_HOST }).catch((e: Error) => ({ status: 0, data: { error: e.message } }));
        const next = normalizeEdge({ ...cfg, purgedAt: Date.now(), updatedBy: userName, updatedAt: new Date().toISOString() });
        await writeEdge(space.id, next);
        return { content: [{ type: 'text', text: JSON.stringify({ ...base, cache_depof_purgada: true, ultima_purga: new Date(next.purgedAt).toISOString(), cloudflare: cf.data, ...extra, nota: 'Los visitantes recibirán la versión nueva en su próxima visita.' }) }] };
      }

      // estado_cloudflare
      const cf = await callCloudflare({ action: 'status', spaceId: space.id, userName });
      if (cf.status === 403) return { content: [{ type: 'text', text: JSON.stringify({ ...base, error: 'El servidor de Cloudflare de Depof solo muestra el estado al dueño o a un colaborador aprobado del espacio.', detalle: cf.data }) }] };
      return { content: [{ type: 'text', text: JSON.stringify({ ...base, cloudflare: cf.data, ...describe(cfg) }) }] };
    } catch (e) {
      throw new ToolError(e instanceof Error ? e.message : 'No se pudo usar Depof Cloudflare y Redis.');
    }
  },
});
