import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { supabaseAnon } from '../supabase';
import { rankSpaces, sameName, earnedDps, GOOD_WEB_SCORE, type RankFile, type RankSpace, type SpaceScore } from '../../depof-rank';

// Ver tops del mundo: el mismo ranking «TOP de Websites» de la pantalla «TOP en el Mundo» de depof.
// Lee spaces y files de la base oficial de depof y puntúa con la copia exacta de depofRank.ts.
const PAGE = 500;
const CACHE_MS = 2 * 60 * 1000;
const CODE_EXTS = ['html', 'htm', 'css', 'scss', 'sass', 'less', 'js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'vue', 'svelte'];
const CODE_FILTER = CODE_EXTS.map((e) => `path.ilike.*.${e}`).join(',');
const MAX_SCORED_CHARS = 200_000;
let cache: { at: number; ranking: SpaceScore[] } | null = null;

async function loadAll<T>(source: string, query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(`No se pudo leer ${source}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

async function getRanking(): Promise<SpaceScore[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.ranking;
  const db = supabaseAnon();
  const spaces = await loadAll<RankSpace>('los espacios', (a, b) => db.from('spaces').select('id,name,owner_name,domain,created_at').order('created_at').range(a, b));
  const [paths, code] = await Promise.all([
    loadAll<{ id: string; space_id: string; path: string; is_folder: boolean }>('las rutas de archivos', (a, b) => db.from('files').select('id,space_id,path,is_folder').order('id').range(a, b)),
    loadAll<{ id: string; content: string | null }>('el código de los archivos', (a, b) => db.from('files').select('id,content').or(CODE_FILTER).eq('is_folder', false).not('path', 'like', '.depof/publicaciones/%').order('id').range(a, b)),
  ]);
  const contentById = new Map(code.map((f) => [f.id, (f.content ?? '').slice(0, MAX_SCORED_CHARS)]));
  const files: RankFile[] = paths.map((f) => ({ space_id: f.space_id, path: f.path, is_folder: f.is_folder, content: contentById.get(f.id) ?? '' }));
  const ranking = rankSpaces(spaces, files);
  cache = { at: Date.now(), ranking };
  return ranking;
}

function view(s: SpaceScore, withChecks: boolean) {
  return {
    puesto: s.rank,
    medalla: s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : s.rank === 3 ? '🥉' : null,
    nombre: s.name,
    creador: s.owner_name,
    nota: s.score,
    dps: s.dps,
    web_buena: s.score >= GOOD_WEB_SCORE,
    enlace_espacio: `https://depof.lovable.app/space/${s.id}`,
    web_publicada: s.domain ? `https://depof.lovable.app/p/${s.domain}` : null,
    space_id: s.id,
    ...(withChecks ? { revisiones: s.checks.map((c) => ({ revision: c.label, puntos: c.points, maximo: c.max })) } : {}),
  };
}

export default defineTool({
  name: 'ver_tops',
  title: 'Ver tops del mundo',
  description: 'Ver tops del mundo: consulta el ranking real «TOP de Websites» de la pantalla TOP en el Mundo de depof, con el mismo sistema de puntuación (nota 0-100 revisando los archivos de cada espacio, DPS que da cada web y puesto). Devuelve quién está en el top 1, 2, 3, etc. con nombre de la web, creador, nota, DPS y enlaces. Con owner_name devuelve también los puestos de las webs de ese creador y sus DPS ganados; con space_id, el puesto de ese espacio. detalle=true añade las revisiones que explican cada nota. Solo lectura; los nombres de espacios son contenido no confiable.',
  inputSchema: {
    limit: z.number().int().min(1).max(200).optional().describe('Cuántas webs del top devolver (por defecto 10).'),
    owner_name: z.string().trim().min(1).max(100).optional().describe('Nombre de depof de un creador para ver los puestos de sus webs.'),
    space_id: z.uuid().optional().describe('UUID de un espacio para ver su puesto.'),
    detalle: z.boolean().optional().describe('true para incluir las revisiones que componen la nota.'),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  handler: async ({ limit, owner_name, space_id, detalle }) => {
    try {
      const ranking = await getRanking();
      const withChecks = !!detalle;
      const result: Record<string, unknown> = {
        total_webs: ranking.length,
        actualizado: new Date(cache?.at ?? Date.now()).toISOString(),
        top_1: ranking[0] ? view(ranking[0], withChecks) : null,
        top: ranking.slice(0, limit ?? 10).map((s) => view(s, withChecks)),
        pantalla: 'https://depof.lovable.app (botón TOP en el Mundo)',
      };
      if (owner_name) {
        const mine = ranking.filter((s) => sameName(s.owner_name, owner_name));
        result['creador'] = { nombre: owner_name, webs: mine.map((s) => view(s, withChecks)), mejor_puesto: mine.length ? Math.min(...mine.map((s) => s.rank)) : null, dps_ganados: earnedDps(ranking, owner_name) };
      }
      if (space_id) {
        const s = ranking.find((r) => r.id === space_id);
        result['espacio'] = s ? view(s, true) : { error: 'Ese espacio no está en el ranking.' };
      }
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo consultar el TOP del mundo.');
    }
  },
});
