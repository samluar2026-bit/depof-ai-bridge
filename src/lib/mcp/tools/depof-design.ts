import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { getSpace, getSpaceRoles, loadSpaceSources, saveTerminalFile } from '../../depof.server';
import { supabaseAnon } from '../supabase';
import { CATEGORIES, DESIGN_CSS, iterate, type CategoryId, type DesignItem } from '../../depof-design-catalog';

const STATE_PATH = '.depof/depof-design.json';
const PAGE_W = 768;
const PAGE_H = 1024;
const categoryIds = CATEGORIES.map((category) => category.id);

const elementSchema = z.object({
  catalogo_key: z.string().trim().min(1).max(300).optional().describe('Clave exacta de un objeto devuelto por action=catalogo.'),
  nombre: z.string().trim().min(1).max(160).optional(),
  html: z.string().max(50000).optional().describe('HTML personalizado solo cuando no se usa catalogo_key.'),
  texto: z.string().max(2000).default('').describe('Texto que se inserta en objetos de texto de la biblioteca.'),
  x: z.number().finite().min(-10000).max(100000),
  y: z.number().finite().min(0).max(100000),
  ancho: z.number().finite().positive().max(20000).optional(),
  alto: z.number().finite().positive().max(20000).optional(),
  rotacion: z.number().finite().min(-36000).max(36000).default(0),
});

function sameName(a: string, b: string) {
  return a.trim().toLocaleLowerCase('es') === b.trim().toLocaleLowerCase('es');
}

async function hasProPlan(name: string) {
  const db = supabaseAnon();
  const { data: spaces, error: spacesError } = await db.from('spaces').select('id,owner_name').order('created_at').limit(5000);
  if (spacesError) throw new Error('No se pudo comprobar el plan de Depof para los objetos Pro.');
  const ids = (spaces ?? []).filter((space) => sameName(space.owner_name, name)).map((space) => space.id);
  if (!ids.length) return false;
  const { data: records, error: plansError } = await db.from('files').select('content').in('space_id', ids).eq('path', '.depof/plan.json').eq('is_folder', false).limit(100);
  if (plansError) throw new Error('No se pudo comprobar el plan de Depof para los objetos Pro.');
  return (records ?? []).some((file) => {
    try {
      const record = JSON.parse(file.content ?? '') as { owner?: string; plan?: string };
      return record.plan === 'pro' && typeof record.owner === 'string' && sameName(record.owner, name);
    } catch { return false; }
  });
}

function renderItem(key: string, isPro: boolean): DesignItem {
  const [rawCategory, ...rest] = key.split(':');
  if (!categoryIds.includes(rawCategory as CategoryId)) throw new Error('La clave no pertenece al catálogo de Depof Design.');
  const category = rawCategory as CategoryId;
  const searchTerm = category === 'themes' ? '' : (rest[0] ?? '');
  for (const item of iterate(category, searchTerm)) {
    if (item.key !== key) continue;
    if (item.pro && !isPro) throw new Error('Este objeto pertenece a la categoría Pro de Depof Design y requiere que tu nombre de Depof tenga el plan Pro. Elige un objeto gratuito o activa Pro desde Depof.');
    return item;
  }
  throw new Error(`No se encontró el objeto del catálogo: ${key}. Vuelve a consultar action=catalogo.`);
}

function renderElement(input: z.infer<typeof elementSchema>, index: number, isPro: boolean) {
  if (input.catalogo_key) {
    const item = renderItem(input.catalogo_key, isPro);
    const html = renderToStaticMarkup(item.render(input.texto.trim()));
    const width = input.ancho ?? Math.min(item.w, PAGE_W);
    const height = input.alto ?? item.h * (width / item.w);
    return {
      id: `dpd-${index + 1}`,
      name: input.nombre ?? item.name.split(' · ')[0] ?? item.name,
      html,
      x: input.x,
      y: input.y,
      w: width,
      h: height,
      bw: item.w,
      bh: item.h,
      rotation: input.rotacion,
      kind: item.category === 'text' ? 'text' as const : 'item' as const,
      catalogo_key: item.key,
    };
  }
  if (!input.html) throw new Error(`El elemento ${index + 1} necesita catalogo_key o html.`);
  const width = input.ancho ?? 300;
  const height = input.alto ?? 180;
  return {
    id: `dpd-${index + 1}`,
    name: input.nombre ?? 'Elemento personalizado',
    html: input.html,
    x: input.x,
    y: input.y,
    w: width,
    h: height,
    bw: width,
    bh: height,
    rotation: input.rotacion,
    kind: 'item' as const,
  };
}

function buildHtml(elements: ReturnType<typeof renderElement>[]) {
  const pageH = Math.max(PAGE_H, ...elements.map((element) => element.y + element.h + 120));
  const body = elements.map((element) =>
    `<div style="position:absolute;left:${element.x}px;top:${element.y}px;width:${element.w}px;height:${element.h}px;overflow:visible"><div style="width:100%;height:100%;transform:rotate(${element.rotation ?? 0}deg);transform-origin:center center"><div style="width:${element.bw}px;height:${element.bh}px;transform:scale(${element.w / element.bw},${element.h / element.bh});transform-origin:0 0">${element.html}</div></div></div>`,
  ).join('\n');
  return { pageH, html: `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Depof Design</title>
<style>${DESIGN_CSS}
html,body{margin:0;padding:0;background:#ffffff}
.dpd-page{position:relative;width:${PAGE_W}px;height:${pageH}px;margin:0 auto;transform-origin:0 0;overflow:hidden}
</style>
</head>
<body>
<div class="dpd-page" id="dpd-page">
${body}
</div>
<script>(function(){var p=document.getElementById("dpd-page");function fit(){var s=Math.min(1,window.innerWidth/${PAGE_W});p.style.transform=s<1?"scale("+s+")":"none";p.style.marginLeft=s<1?"0":"auto";document.body.style.height=(${pageH}*s)+"px"}window.addEventListener("resize",fit);fit()})();</script>
</body>
</html>
` };
}

export default defineTool({
  name: 'Depof_Design',
  title: 'Utiliza Depof Design',
  description: 'Conecta y utiliza el catálogo real de Depof Design de Depof, no un editor inventado. action=catalogo busca en la misma biblioteca de más de 900.000 variantes (secciones, temas, interfaces, bloques, iconos, textos, letras y números) y devuelve claves para elegir objetos. action=ver recupera la pista previa guardada por esta herramienta. action=guardar renderiza los objetos reales del catálogo con renderToStaticMarkup, los coloca con coordenadas, tamaño y rotación, genera el mismo HTML/CSS de exportación del botón Guardar de Depof Design y lo guarda en el espacio. Conserva el estado para continuar editándolo y usa saveTerminalFile para preservar el historial de versiones. Solo el dueño o un colaborador aprobado puede guardar. Antes de guardar, muestra el diseño y espera confirmación explícita (confirmacion_usuario=true). Por defecto guarda en depof-design.html; reemplazar_index=true permite reemplazar index.html.',
  inputSchema: {
    action: z.enum(['catalogo', 'ver', 'guardar']).describe('catalogo: buscar objetos de la biblioteca real. ver: recuperar la pista previa. guardar: exportar y guardar el diseño en Depof.'),
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(80).optional().describe('Nombre exacto de Depof. Obligatorio para guardar; debe ser el dueño o un colaborador aprobado.'),
    categoria: z.enum(CATEGORIES.map((category) => category.id) as [CategoryId, ...CategoryId[]]).optional().describe('Categoría de la biblioteca: sections, themes, interfaces, blocks, icons, text, glyphs o pro.'),
    buscar: z.string().trim().max(100).default('').describe('Término para filtrar la biblioteca.'),
    offset: z.number().int().min(0).max(5000).default(0).describe('Número de objetos que se omiten en la categoría y búsqueda actuales.'),
    limite: z.number().int().min(1).max(50).default(24).describe('Cantidad de resultados del catálogo (máximo 50).'),
    elementos: z.array(elementSchema).min(1).max(300).optional().describe('Objetos para la pista previa, de atrás hacia delante. Usa catalogo_key de action=catalogo o html personalizado; incluye x/y y opcionalmente ancho, alto y rotacion.'),
    confirmacion_usuario: z.boolean().default(false).describe('Solo true después de mostrar el diseño al usuario y recibir su confirmación explícita.'),
    reemplazar_index: z.boolean().default(false).describe('Si true guarda en index.html; por defecto guarda en depof-design.html sin reemplazar la página principal.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  handler: async (args) => {
    try {
      const space = await getSpace(args.space_id);
      const files = await loadSpaceSources(space.id, false);

      if (args.action === 'catalogo') {
        if (!args.categoria) throw new Error('Indica categoria. Puedes elegir: sections, themes, interfaces, blocks, icons, text, glyphs o pro.');
        const iterator = iterate(args.categoria, args.buscar);
        const results: { key: string; name: string; category: string; width: number; height: number; level: string; pro: boolean }[] = [];
        let skipped = 0;
        for (const item of iterator) {
          if (skipped < args.offset) { skipped++; continue; }
          results.push({ key: item.key, name: item.name, category: item.category, width: item.w, height: item.h, level: item.level, pro: item.pro });
          if (results.length >= args.limite) break;
        }
        return { content: [{ type: 'text', text: JSON.stringify({
          space_id: space.id, space_name: space.name, categoria: args.categoria, buscar: args.buscar,
          offset: args.offset, resultados: results, siguiente_offset: results.length === args.limite ? args.offset + results.length : null,
          categorias: CATEGORIES.map(({ id, label, total }) => ({ id, nombre: label, total })),
          total_objetos: CATEGORIES.reduce((sum, category) => sum + category.total, 0),
        }) }] };
      }

      const stateFile = files.find((file) => file.path === STATE_PATH);
      if (args.action === 'ver') {
        let state: unknown = null;
        if (stateFile?.content) {
          try { state = JSON.parse(stateFile.content); } catch { state = { error: 'El estado guardado no es JSON válido.' }; }
        }
        return { content: [{ type: 'text', text: JSON.stringify({
          space_id: space.id, space_name: space.name, dueño: space.owner_name,
          estado_guardado: state,
          archivos_disponibles: files.filter((file) => ['depof-design.html', 'index.html', STATE_PATH].includes(file.path)).map((file) => file.path),
          abrir_espacio: `https://depof.lovable.app/space/${space.id}`,
          mensaje: state ? 'Pista previa recuperada. Puedes cambiar posiciones, tamaños, rotación o elementos y volver a guardar.' : 'Todavía no hay una pista previa guardada por esta herramienta. Usa action=catalogo para elegir objetos.',
        }) }] };
      }

      const userName = args.user_name?.trim();
      if (!userName) throw new Error('Falta user_name: pide el nombre exacto de Depof.');
      const roles = await getSpaceRoles([space.id], userName);
      const role = roles[space.id] ?? 'visitor';
      if (role !== 'owner' && role !== 'collaborator') {
        throw new Error(`No se puede guardar Depof Design: ${userName} no es el dueño ni un colaborador aprobado de "${space.name}".`);
      }
      if (args.confirmacion_usuario !== true) {
        throw new Error('No se guardó. Primero presenta al usuario el diseño y espera su confirmación explícita; después llama con confirmacion_usuario=true.');
      }
      if (!args.elementos?.length) throw new Error('Faltan elementos. Usa action=catalogo para elegir objetos y envía la pista previa completa en elementos.');
      const needsPro = args.elementos.some((element) => element.catalogo_key?.startsWith('pro:'));
      const isPro = needsPro ? await hasProPlan(userName) : false;
      const elements = args.elementos.map((element, index) => renderElement(element, index, isPro));
      const totalHtml = elements.reduce((sum, element) => sum + element.html.length, 0);
      if (totalHtml > 900000) throw new Error('El diseño supera el límite de HTML permitido (900 KB).');
      const { pageH, html } = buildHtml(elements);
      const path = args.reemplazar_index ? 'index.html' : 'depof-design.html';
      const state = JSON.stringify({ version: 1, page_width: PAGE_W, page_height: pageH, elements }, null, 2);

      const { data: folder } = await supabaseAnon().from('files').select('id').eq('space_id', space.id).eq('path', '.depof').eq('is_folder', true).maybeSingle();
      if (!folder) {
        const { error } = await supabaseAnon().from('files').insert({ space_id: space.id, path: '.depof', is_folder: true, content: '' });
        if (error && !/duplicate|unique/i.test(error.message)) throw new Error('No se pudo preparar el almacenamiento del diseño.');
      }
      await saveTerminalFile(space.id, STATE_PATH, state);
      await saveTerminalFile(space.id, path, html);

      return { content: [{ type: 'text', text: JSON.stringify({
        saved: true, tool_id: 'Depof_Design', space_id: space.id, space_name: space.name, role,
        path, state_path: STATE_PATH, elements_saved: elements.length, page_width: PAGE_W, page_height: pageH,
        history_preserved: true, abrir_espacio: `https://depof.lovable.app/space/${space.id}`,
        message: `Diseño guardado con la biblioteca y exportación de Depof Design en ${path}. La pista previa quedó guardada para recuperarla con action=ver. Las versiones anteriores se conservan en el historial de Depof.`,
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo utilizar Depof Design.');
    }
  },
});
