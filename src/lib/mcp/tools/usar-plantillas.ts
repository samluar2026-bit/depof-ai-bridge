import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { createFile, editFile, getSpace, getSpaceRoles } from '../../depof.server';
import { supabaseAnon } from '../supabase';
import { DEPOF_TEMPLATES, TEMPLATE_GROUPS, TEMPLATE_STYLES, buildTemplate } from '../../depof-templates';

const FILES = ['index.html', 'style.css', 'script.js'] as const;
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');

// Igual que el botón Plantillas del editor: solo el dueño y los colaboradores aprobados pueden aplicar.
export default defineTool({
  name: 'usar_plantillas',
  title: 'Usar plantillas de Depof',
  description: 'Usa las 90 plantillas oficiales de Depof (15 tipos de web × 6 estilos), las mismas del botón Plantillas del editor. action=listar busca por grupo, estilo o texto; action=ver muestra los detalles de una plantilla; action=aplicar escribe index.html, style.css y script.js en el espacio. Aplicar solo se permite al dueño o a un colaborador aprobado del espacio (igual que el editor); en espacios públicos ajenos no se aplica: sugiere pedir ser colaborador con solitudades_spaces. Antes de aplicar, di al usuario qué archivos se reemplazarán (la versión anterior queda en el historial), pide confirmación y llama con autorizado=true.',
  inputSchema: {
    action: z.enum(['listar', 'ver', 'aplicar']).describe('listar: catálogo filtrado. ver: detalle de una plantilla. aplicar: escribe la plantilla en un espacio.'),
    grupo: z.string().trim().max(40).optional().describe(`Para listar: ${TEMPLATE_GROUPS.filter((g) => g !== 'Todas').join(', ')}.`),
    estilo: z.string().trim().max(40).optional().describe(`Para listar: ${TEMPLATE_STYLES.map((s) => `${s.id} (${s.name})`).join(', ')}.`),
    buscar: z.string().trim().max(80).optional().describe('Para listar: texto libre, por ejemplo "restaurante" o "gimnasio".'),
    plantilla_id: z.string().trim().max(80).optional().describe('Para ver o aplicar: id de la plantilla, por ejemplo restaurante-noche.'),
    space_id: z.uuid().optional().describe('Para aplicar: UUID del espacio.'),
    user_name: z.string().trim().min(1).max(80).optional().describe('Para aplicar: nombre de depof del dueño o colaborador aprobado.'),
    autorizado: z.boolean().default(false).describe('Para aplicar: true solo tras confirmación explícita del usuario.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async ({ action, grupo, estilo, buscar, plantilla_id, space_id, user_name, autorizado }) => {
    try {
      const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });
      if (action === 'listar') {
        let list = DEPOF_TEMPLATES;
        if (grupo) list = list.filter((t) => norm(t.group) === norm(grupo));
        if (estilo) list = list.filter((t) => norm(t.style.id) === norm(estilo) || norm(t.style.name) === norm(estilo));
        if (buscar) { const q = norm(buscar); list = list.filter((t) => norm(`${t.name} ${t.group} ${t.description}`).includes(q)); }
        return reply({ total: list.length, grupos: TEMPLATE_GROUPS.filter((g) => g !== 'Todas'), estilos: TEMPLATE_STYLES.map((s) => ({ id: s.id, nombre: s.name })),
          plantillas: list.slice(0, 60).map((t) => ({ id: t.id, nombre: t.name, grupo: t.group, emoji: t.emoji, descripcion: t.description })) });
      }
      const t = DEPOF_TEMPLATES.find((x) => x.id === plantilla_id);
      if (!t) throw new Error('Plantilla no encontrada. Usa action=listar para ver los ids.');
      if (action === 'ver') {
        return reply({ id: t.id, nombre: t.name, grupo: t.group, descripcion: t.description, marca: t.kind.brand, lema: t.kind.tagline, portada: t.kind.hero, boton: t.kind.cta,
          estilo: { nombre: t.style.name, fondo: t.style.bg, principal: t.style.primary, acento: t.style.accent, fuente: t.style.font },
          secciones: t.kind.items.map((i) => i.title), archivos: [...FILES] });
      }
      if (!space_id || !user_name) throw new Error('Para aplicar indica space_id y user_name.');
      const space = await getSpace(space_id);
      const role = (await getSpaceRoles([space_id], user_name))[space_id] ?? 'visitor';
      if (role === 'visitor') throw new Error(`«${user_name}» no es el dueño ni un colaborador aprobado de «${space.name}». Solo ellos pueden aplicar plantillas; para pedir acceso usa solitudades_spaces.`);
      const { data: rows, error: filesError } = await supabaseAnon().from('files').select('path,is_folder').eq('space_id', space_id).in('path', [...FILES]);
      if (filesError) throw new Error('No se pudieron leer los archivos del espacio.');
      const folder = (rows ?? []).find((r) => r['is_folder']);
      if (folder) throw new Error(`Ya hay una carpeta llamada ${String(folder['path'])}.`);
      const existing = new Set((rows ?? []).map((r) => String(r['path'])));
      const replaced = FILES.filter((f) => existing.has(f));
      if (!autorizado) {
        return reply({ estado: 'confirmacion_necesaria', plantilla: t.name, espacio: space.name, se_reemplazan: replaced, se_crean: FILES.filter((f) => !existing.has(f)),
          mensaje: 'Muestra esto al usuario y, si confirma, vuelve a llamar con autorizado=true. Lo reemplazado queda en el historial de versiones.' });
      }
      const files = buildTemplate(t);
      for (const path of FILES) {
        if (existing.has(path)) await editFile(space_id, path, files[path]);
        else await createFile(space_id, path, files[path]);
      }
      return reply({ estado: 'aplicada', plantilla: t.name, espacio: space.name, reemplazados: replaced, creados: FILES.filter((f) => !existing.has(f)), url: `https://depof.lovable.app/space/${space_id}` });
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo usar la plantilla.');
    }
  },
});
