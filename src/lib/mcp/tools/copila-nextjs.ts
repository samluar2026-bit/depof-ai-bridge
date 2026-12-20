import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { compileNextSpace, createNextInSpace } from '../../nextjs-server.server';

export default defineTool({
  name: 'copila_nextjs',
  title: 'Copila Next.js',
  description: 'Crea y compila un proyecto Next.js en un espacio de depof (tuyo o público donde seas colaborador). action=crear genera la estructura Next.js en el mismo espacio para gestionarlo (package.json, páginas y una ruta de servidor /api/hola); no sobrescribe archivos y, si había index.html, lo conserva en public/web-original.html. modo=vista_previa usa Next.js 12.1.6 (Pages Router), que la vista previa de depof ejecuta; modo=moderno usa Next.js 15 (App Router), que solo se ve al publicar. action=compilar revisa el proyecto (package.json, página de inicio, layout, "use client", rutas API, imports, sintaxis y límites de 40 archivos/8 MB) y lista errores con archivo y línea. Úsalo SIEMPRE antes de publicar_con_servidor y corrige los errores con edit_file.',
  inputSchema: {
    action: z.enum(['compilar', 'crear']).describe('compilar: solo revisa (no cambia nada). crear: crea el proyecto Next.js en el espacio.'),
    space_id: z.uuid().describe('UUID del espacio.'),
    user_name: z.string().trim().min(1).max(80).optional().describe('Nombre de depof del dueño o de un colaborador aprobado. Obligatorio para crear.'),
    modo: z.enum(['vista_previa', 'moderno']).default('vista_previa').describe('Solo para crear. vista_previa: Next.js 12.1.6, funciona en la vista previa de depof. moderno: Next.js 15 App Router.'),
    conservar_html: z.boolean().default(true).describe('Solo para crear. Si el espacio tiene index.html, lo empaqueta en public/web-original.html y la página de inicio lo muestra.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async ({ action, space_id, user_name, modo, conservar_html }) => {
    try {
      if (action === 'crear') {
        if (!user_name) throw new Error('Para crear el proyecto Next.js pide al usuario su nombre de depof (user_name).');
        return { content: [{ type: 'text', text: JSON.stringify(await createNextInSpace(space_id, user_name, modo, conservar_html)) }] };
      }
      return { content: [{ type: 'text', text: JSON.stringify(await compileNextSpace(space_id)) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo completar copila_nextjs.');
    }
  },
});
