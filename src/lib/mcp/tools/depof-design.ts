import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles, loadSpaceSources, saveTerminalFile } from '../../depof.server';
import { supabaseAnon } from '../supabase';

const STATE_PATH = '.depof/depof-design.json';
const DESIGN_CSS = `
@keyframes dpd-aurora{0%{transform:translate(-4%,-2%) rotate(0)}50%{transform:translate(4%,3%) rotate(8deg)}100%{transform:translate(-4%,-2%) rotate(0)}}
@keyframes dpd-holo{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}
@keyframes dpd-spin{to{transform:rotate(360deg)}}
@keyframes dpd-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}
@keyframes dpd-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.dpd-aurora{animation:dpd-aurora 12s ease-in-out infinite}
.dpd-holo{animation:dpd-holo 6s ease infinite}
.dpd-spin{animation:dpd-spin 20s linear infinite}
.dpd-pulse{animation:dpd-pulse 2.4s ease-in-out infinite}
.dpd-marquee{animation:dpd-marquee 18s linear infinite}
`;

const elementSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  html: z.string().max(50000).describe('HTML del bloque elegido de la biblioteca de Depof Design.'),
  x: z.number().finite().min(-10000).max(100000),
  y: z.number().finite().min(-10000).max(100000),
  w: z.number().finite().positive().max(20000),
  h: z.number().finite().positive().max(20000),
  bw: z.number().finite().positive().max(20000),
  bh: z.number().finite().positive().max(20000),
  rotation: z.number().finite().min(-36000).max(36000).default(0),
  kind: z.enum(['item', 'text', 'draw']).default('item'),
});

function buildHtml(elements: z.infer<typeof elementSchema>[]) {
  const pageW = 768;
  const pageH = Math.max(1024, ...elements.map((element) => element.y + element.h + 120));
  const body = elements.map((element) =>
    `<div style="position:absolute;left:${element.x}px;top:${element.y}px;width:${element.w}px;height:${element.h}px;overflow:visible"><div style="width:100%;height:100%;transform:rotate(${element.rotation ?? 0}deg);transform-origin:center center"><div style="width:${element.bw}px;height:${element.bh}px;transform:scale(${element.w / element.bw},${element.h / element.bh});transform-origin:0 0">${element.html}</div></div></div>`,
  ).join('\\n');
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Depof Design</title>
<style>${DESIGN_CSS}
html,body{margin:0;padding:0;background:#ffffff}
.dpd-page{position:relative;width:${pageW}px;height:${pageH}px;margin:0 auto;transform-origin:0 0;overflow:hidden}
</style>
</head>
<body>
<div class="dpd-page" id="dpd-page">
${body}
</div>
<script>(function(){var p=document.getElementById("dpd-page");function fit(){var s=Math.min(1,window.innerWidth/${pageW});p.style.transform=s<1?"scale("+s+")":"none";p.style.marginLeft=s<1?"0":"auto";document.body.style.height=(${pageH}*s)+"px"}window.addEventListener("resize",fit);fit()})();</script>
</body>
</html>
`;
}

export default defineTool({
  name: 'Depof_Design',
  title: 'Utiliza Depof Design',
  description: 'Conecta con Depof Design, el editor visual real de Depof. No crea un editor distinto: utiliza el mismo formato de objetos, dimensiones, posiciones, escalado, rotación, CSS de la biblioteca y exportación HTML que usa src/components/design/DepofDesign.tsx. action=ver consulta el diseño que la IA guardó anteriormente. action=guardar recibe los elementos que la IA colocó en la pista previa, genera la misma página HTML que el botón Guardar de Depof Design y la guarda en el espacio de Depof mediante saveTerminalFile, conservando el historial de versiones. Por defecto guarda en depof-design.html para no reemplazar index.html; reemplazar_index=true permite guardar en index.html. Solo el dueño o un colaborador aprobado puede guardar. Antes de guardar, muestra al usuario el diseño y espera confirmación explícita (confirmacion_usuario=true).',
  inputSchema: {
    action: z.enum(['ver', 'guardar']).describe('ver: leer el estado y el último archivo guardado por esta herramienta. guardar: generar y guardar el diseño visual.'),
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(80).optional().describe('Nombre exacto de Depof. Obligatorio para guardar; debe ser el dueño o un colaborador aprobado.'),
    confirmacion_usuario: z.boolean().default(false).describe('Solo true después de mostrar al usuario el diseño que se va a guardar y recibir su confirmación explícita.'),
    elementos: z.array(elementSchema).min(1).max(300).optional().describe('Objetos colocados en la pista previa, en orden de atrás hacia delante. Cada objeto incluye HTML, posición x/y, tamaño w/h, tamaño base bw/bh y rotación. Usa action=ver antes para continuar un diseño guardado.'),
    reemplazar_index: z.boolean().default(false).describe('Si es true guarda en index.html (reemplazándolo y conservando historial). Por defecto guarda en depof-design.html y no altera index.html.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  handler: async (args) => {
    try {
      const space = await getSpace(args.space_id);
      const files = await loadSpaceSources(space.id, false);
      const stateFile = files.find((file) => file.path === STATE_PATH);
      if (args.action === 'ver') {
        let state: unknown = null;
        if (stateFile?.content) {
          try { state = JSON.parse(stateFile.content); } catch { state = { error: 'El estado guardado no es JSON válido.' }; }
        }
        const savedPage = files.find((file) => file.path === 'depof-design.html' || file.path === 'index.html');
        return { content: [{ type: 'text', text: JSON.stringify({
          space_id: space.id,
          space_name: space.name,
          dueño: space.owner_name,
          estado_guardado: state,
          archivos_disponibles: files.filter((file) => ['depof-design.html', 'index.html', STATE_PATH].includes(file.path)).map((file) => file.path),
          ultimo_html: savedPage?.path ?? null,
          abrir_espacio: `https://depof.lovable.app/space/${space.id}`,
          mensaje: state ? 'Diseño recuperado. Puedes modificar los elementos y volver a guardar.' : 'Todavía no hay un estado de Depof Design guardado por esta herramienta. Puedes crear los elementos y usar action=guardar.',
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
      if (!args.elementos?.length) throw new Error('Faltan elementos. Añade al menos un objeto a la pista previa.');
      const totalHtml = args.elementos.reduce((sum, element) => sum + element.html.length, 0);
      if (totalHtml > 900000) throw new Error('El diseño supera el límite de HTML permitido (900 KB).');

      const path = args.reemplazar_index ? 'index.html' : 'depof-design.html';
      const html = buildHtml(args.elementos);
      const state = JSON.stringify({ version: 1, page_width: 768, page_height: Math.max(1024, ...args.elementos.map((element) => element.y + element.h + 120)), elements: args.elementos }, null, 2);
      const folderExists = await supabaseAnon().from('files').select('id').eq('space_id', space.id).eq('path', '.depof').eq('is_folder', true).maybeSingle();
      if (!folderExists.data) {
        const { error } = await supabaseAnon().from('files').insert({ space_id: space.id, path: '.depof', is_folder: true, content: '' });
        if (error && !/duplicate|unique/i.test(error.message)) throw new Error('No se pudo preparar el almacenamiento del diseño.');
      }
      await saveTerminalFile(space.id, STATE_PATH, state);
      await saveTerminalFile(space.id, path, html);
      return { content: [{ type: 'text', text: JSON.stringify({
        saved: true,
        tool_id: 'Depof_Design',
        space_id: space.id,
        space_name: space.name,
        role,
        path,
        state_path: STATE_PATH,
        elements_saved: args.elementos.length,
        page_width: 768,
        page_height: Math.max(1024, ...args.elementos.map((element) => element.y + element.h + 120)),
        history_preserved: true,
        abrir_espacio: `https://depof.lovable.app/space/${space.id}`,
        message: `Diseño guardado con el formato de exportación de Depof Design en ${path}. El estado también quedó guardado para que la IA pueda recuperarlo con action=ver. Las versiones anteriores se conservan en el historial de Depof.`,
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo utilizar Depof Design.');
    }
  },
});
