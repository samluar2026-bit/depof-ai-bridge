import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles, loadSpaceSources, saveTerminalFile } from '../../depof.server';
import { supabaseAnon } from '../supabase';
// Copia exacta del motor del Advanced Designer de Depof (src/lib/designer.ts del repo depof):
// mismos archivos, mismo formato JSON, mismo CSS generado y mismas animaciones.
import {
  ANIMATION_PRESETS, BREAKPOINTS, DESIGNER_CSS, DESIGNER_JSON, cleanValue, generateCss, isNextProject,
  nextImportChange, parseDeclarations, parseDesigner, ruleKey, validName, validProp,
  type Breakpoint, type DesignerData, type KeyframeStep, type StyleProps,
} from '../../designer';

const PRESETS = Object.keys(ANIMATION_PRESETS) as [string, ...string[]];
const MAX_CSS_OUT = 12000;

// Igual que parseDesigner de Depof: un selector con { } < > ; se descarta al cargar, así que se rechaza aquí.
const selectorSchema = z.string().trim().min(1).max(300)
  .refine((s) => !/[{}<>;]/.test(s) && !/\/\*|\*\//.test(s), 'El selector no puede contener { } < > ; ni comentarios. Usa #id, .clase, etiquetas o selectores descendientes con espacios (por ejemplo ".hero h1"), no ">".');

const estilosSchema = z.union([
  z.record(z.string(), z.string().max(400)),
  z.string().max(8000),
]).describe('Estilos CSS: objeto {"display":"flex","gap":"16px"} o texto "display: flex; gap: 16px". Un valor vacío "" quita esa propiedad.');

function toProps(input: Record<string, string> | string | undefined) {
  const accepted: StyleProps = {};
  const removed: string[] = [];
  const ignored: string[] = [];
  if (input === undefined) return { accepted, removed, ignored };
  if (typeof input === 'string') {
    Object.assign(accepted, parseDeclarations(input));
    return { accepted, removed, ignored };
  }
  for (const [rawProp, rawValue] of Object.entries(input)) {
    const prop = rawProp.trim().toLowerCase();
    if (!validProp(prop)) { ignored.push(rawProp); continue; }
    const value = cleanValue(rawValue);
    if (value) accepted[prop] = value; else removed.push(prop);
  }
  return { accepted, removed, ignored };
}

function summary(data: DesignerData) {
  return {
    reglas: Object.entries(data.rules).map(([selector, rule]) => ({ selector, ...rule })),
    keyframes: Object.keys(data.keyframes),
  };
}

function htmlHints(files: { path: string; content: string }[]) {
  const ids = new Set<string>();
  const classes = new Set<string>();
  for (const file of files) {
    if (!/\.(html?|jsx|tsx|vue|svelte)$/i.test(file.path)) continue;
    for (const m of file.content.matchAll(/\bid=["']([A-Za-z][\w-]*)["']/g)) if (ids.size < 80 && m[1]) ids.add(`#${m[1]}`);
    for (const m of file.content.matchAll(/\b(?:class|className)=["']([^"'{}]+)["']/g)) {
      for (const c of (m[1] ?? '').split(/\s+/)) if (classes.size < 120 && /^[A-Za-z_][\w-]*$/.test(c)) classes.add(`.${c}`);
    }
  }
  return { ids: [...ids], clases: [...classes] };
}

async function logActivity(spaceId: string, user: string, action: string, existing: string | undefined) {
  // Mismo registro que usa Depof (.depof/actividad.json), sin bloquear el guardado si falla.
  try {
    let list: unknown = [];
    try { list = existing ? JSON.parse(existing) : []; } catch { list = []; }
    const entry = { id: crypto.randomUUID(), at: new Date().toISOString(), user, action, path: DESIGNER_CSS, detail: 'vía MCP (IA)' };
    const next = [...(Array.isArray(list) ? list : []), entry].slice(-1000);
    const content = JSON.stringify(next, null, 2);
    const path = '.depof/actividad.json';
    const db = supabaseAnon();
    const { data: folder } = await db.from('files').select('id').eq('space_id', spaceId).eq('path', '.depof').maybeSingle();
    if (!folder) await db.from('files').insert({ space_id: spaceId, path: '.depof', is_folder: true, content: '' });
    const { data: row } = await db.from('files').select('id').eq('space_id', spaceId).eq('path', path).maybeSingle();
    if (row) await db.from('files').update({ content }).eq('id', row['id']);
    else await db.from('files').insert({ space_id: spaceId, path, is_folder: false, content });
  } catch { /* el registro nunca impide guardar */ }
}

export default defineTool({
  name: 'utilizar_advanced_designer',
  title: 'Utilizar Advanced Designer',
  description: 'Usa el Advanced Designer de Depof (el diseñador visual estilo Webflow del botón Advanced Designer del espacio) para diseñar una web: estilos por breakpoint (pc, tablet ≤991px, mobile ≤767px), estado hover, Layout, Flexbox, CSS Grid, espaciado, tamaño, posición, tipografía, fondos, bordes, efectos y animaciones con keyframes. Guarda exactamente lo mismo que el botón Guardar del diseñador: depof-designer.json (estado editable, se puede seguir editando en depof) y depof-designer.css (CSS generado que usan la vista previa, la web publicada y Next.js; en Next.js añade el import en _app/layout). action=ver lee el diseño actual, los ids/clases del HTML y las animaciones disponibles (no necesita user_name). action=aplicar_estilos, animar y quitar_regla modifican el diseño y piden user_name (nombre de depof). Si user_name es el DUEÑO del espacio (espacio propio) no hace falta autorización. Si el espacio es de otra persona (espacio público ajeno, aunque seas colaborador), modificarlo sin permiso es vandalismo: OBLIGATORIO pedir al usuario una autorización escrita y pasar su texto exacto en autorizacion_escrita; nunca la inventes ni la escribas tú. Usa antes action=ver para elegir selectores reales.',
  inputSchema: {
    action: z.enum(['ver', 'aplicar_estilos', 'animar', 'quitar_regla']).describe('ver: leer el diseño. aplicar_estilos: añadir/cambiar/quitar propiedades de un selector. animar: aplicar una animación (preset de Depof o keyframes propios). quitar_regla: borrar los estilos de un selector.'),
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(60).optional().describe('Nombre de depof de quien diseña. Obligatorio salvo en action=ver.'),
    autorizacion_escrita: z.string().trim().max(500).optional().describe('Solo en espacios que NO son del user_name: el texto exacto que el usuario escribió autorizando el cambio. Obligatorio en esos casos.'),
    selector: selectorSchema.optional().describe('Selector CSS del elemento: #id, .clase, etiqueta o descendiente con espacios (".hero h1"). Obligatorio salvo en action=ver.'),
    breakpoint: z.enum(['pc', 'tablet', 'mobile']).default('pc').describe('pc (base), tablet (≤991px) o mobile (≤767px). En quitar_regla, omítelo con todos_los_breakpoints=true para borrar todos.'),
    estado: z.enum(['normal', 'hover']).default('normal').describe('normal o hover (al pasar el ratón).'),
    estilos: estilosSchema.optional(),
    reemplazar: z.boolean().default(false).describe('aplicar_estilos: true reemplaza todos los estilos del selector en ese breakpoint y estado; false los combina.'),
    preset: z.enum(PRESETS).optional().describe(`animar: animación de Depof (${PRESETS.join(', ')}).`),
    keyframes: z.object({
      nombre: z.string().trim().min(1).max(41).describe('Nombre de la animación (letras, números, - y _; empieza por letra).'),
      pasos: z.array(z.object({ offset: z.number().min(0).max(100), estilos: z.record(z.string(), z.string().max(400)) })).min(2).max(20),
    }).optional().describe('animar: keyframes propios en lugar de un preset.'),
    todos_los_breakpoints: z.boolean().default(false).describe('quitar_regla: borra el selector en pc, tablet y mobile.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async (args) => {
    try {
      const space = await getSpace(args.space_id);
      const files = await loadSpaceSources(args.space_id, false);
      const jsonFile = files.find((f) => f.path === DESIGNER_JSON);
      const data = parseDesigner(jsonFile?.content);
      const designerUrl = `https://depof.lovable.app/advanced-designer?space=${space.id}`;

      if (args.action === 'ver') {
        return { content: [{ type: 'text', text: JSON.stringify({
          space_id: space.id, space_name: space.name, dueño: space.owner_name, abrir_en_depof: designerUrl,
          es_nextjs: isNextProject(files), tiene_diseno: Boolean(jsonFile),
          breakpoints: BREAKPOINTS.map((b) => ({ id: b.id, nombre: b.label, media: b.media ?? 'base' })),
          animaciones_disponibles: PRESETS,
          ...summary(data),
          selectores_sugeridos: htmlHints(files),
          css_actual: generateCss(data).slice(0, MAX_CSS_OUT),
        }) }] };
      }

      const userName = args.user_name?.trim();
      if (!userName) throw new Error('Falta user_name: pide al usuario su nombre de depof.');
      const roles = await getSpaceRoles([space.id], userName);
      const role = roles[space.id] ?? 'visitor';
      const propio = role === 'owner';
      if (!propio && (args.autorizacion_escrita?.trim().length ?? 0) < 10) {
        throw new Error(`Este espacio ("${space.name}") es de ${space.owner_name}, no de ${userName}. Modificarlo sin permiso es vandalismo: pide al usuario una autorización escrita (al menos 10 caracteres, con sus propias palabras) y pásala en autorizacion_escrita. No la inventes.`);
      }
      if (!args.selector) throw new Error('Falta selector. Usa action=ver para ver los ids y clases del espacio.');

      const bp = args.breakpoint as Breakpoint;
      const key = ruleKey(args.selector, args.estado === 'hover' ? ':hover' : '');
      const rule = { ...(data.rules[key] ?? {}) };
      const detalle: Record<string, unknown> = { selector: key, breakpoint: bp };
      let actionText = '';

      if (args.action === 'aplicar_estilos') {
        if (args.estilos === undefined) throw new Error('Falta estilos.');
        const { accepted, removed, ignored } = toProps(args.estilos);
        const props: StyleProps = args.reemplazar ? {} : { ...(rule[bp] ?? {}) };
        for (const p of removed) delete props[p];
        Object.assign(props, accepted);
        if (Object.keys(props).length) rule[bp] = props; else delete rule[bp];
        Object.assign(detalle, { aplicados: accepted, quitados: removed, ignorados: ignored });
        actionText = 'cambió estilos con Advanced Designer';
      } else if (args.action === 'animar') {
        let name: string;
        if (args.keyframes) {
          name = args.keyframes.nombre;
          if (!validName(name)) throw new Error('Nombre de animación no válido: usa letras, números, - o _, empezando por letra.');
          const steps: KeyframeStep[] = args.keyframes.pasos.map((s) => ({ offset: Math.round(s.offset), props: toProps(s.estilos).accepted }));
          data.keyframes[name] = steps;
        } else if (args.preset) {
          name = args.preset;
          if (!data.keyframes[name]) data.keyframes[name] = ANIMATION_PRESETS[name] ?? [];
        } else throw new Error('Indica preset o keyframes.');
        // Igual que el botón de preset del diseñador: mantiene duración/curva/relleno si ya existen.
        const current = rule[bp] ?? {};
        const extra = toProps(args.estilos).accepted;
        rule[bp] = {
          ...current,
          'animation-name': name,
          'animation-duration': current['animation-duration'] || '0.8s',
          'animation-timing-function': current['animation-timing-function'] || 'ease-out',
          'animation-fill-mode': current['animation-fill-mode'] || 'both',
          ...extra,
        };
        Object.assign(detalle, { animacion: name, estilos: rule[bp] });
        actionText = 'añadió una animación con Advanced Designer';
      } else {
        if (args.todos_los_breakpoints) { for (const b of ['pc', 'tablet', 'mobile'] as Breakpoint[]) delete rule[b]; }
        else delete rule[bp];
        detalle['todos_los_breakpoints'] = args.todos_los_breakpoints;
        actionText = 'quitó estilos con Advanced Designer';
      }

      if (Object.keys(rule).length) data.rules[key] = rule; else delete data.rules[key];
      // Normaliza con el mismo parser de Depof para que lo guardado se cargue igual en el diseñador.
      const finalData = parseDesigner(JSON.stringify(data));
      const css = generateCss(finalData);
      const changes = [
        { path: DESIGNER_JSON, content: JSON.stringify(finalData, null, 2) },
        { path: DESIGNER_CSS, content: css },
      ];
      const withCss = [...files.filter((f) => f.path !== DESIGNER_CSS), { path: DESIGNER_CSS, content: css }];
      const nextChange = nextImportChange(withCss);
      if (nextChange) changes.push(nextChange);
      const saved: string[] = [];
      for (const change of changes) {
        if (files.find((f) => f.path === change.path)?.content === change.content) continue;
        await saveTerminalFile(space.id, change.path, change.content);
        saved.push(change.path);
      }
      if (saved.length) await logActivity(space.id, userName, actionText, files.find((f) => f.path === '.depof/actividad.json')?.content);

      return { content: [{ type: 'text', text: JSON.stringify({
        space_id: space.id, space_name: space.name, role, espacio_propio: propio,
        autorizacion_escrita: propio ? null : args.autorizacion_escrita,
        ...detalle, archivos_guardados: saved, abrir_en_depof: designerUrl,
        css: css.slice(0, MAX_CSS_OUT),
        message: saved.length
          ? `Diseño guardado con el Advanced Designer de Depof${nextChange ? ` (también añadí el import del CSS en ${nextChange.path})` : ''}. Ya se ve en la vista previa; la web publicada se actualiza al volver a publicar.`
          : 'No había cambios que guardar.',
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo usar el Advanced Designer.');
    }
  },
});
