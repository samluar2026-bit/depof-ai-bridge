import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles, loadSpaceSources } from '../../depof.server';
import { testWebApp } from '../apps/test-web-view';
import {
  FAIL, MAX_ACTIONS, OK, buildTestPage, decodeSession, encodeSession, summarizePage,
  validateTestWebAction, type TestWebAction,
} from '../../test-web';

const MAX_PAGE_BYTES = 1024 * 1024;

const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('click'), selector: z.string().max(500).optional(), text: z.string().max(200).optional(), x: z.number().min(-10000).max(10000).optional(), y: z.number().min(-10000).max(10000).optional() }),
  z.object({ type: z.literal('fill'), selector: z.string().min(1).max(500), text: z.string().max(2000) }),
  z.object({ type: z.literal('type'), selector: z.string().min(1).max(500), text: z.string().max(2000) }),
  z.object({ type: z.literal('press'), selector: z.string().max(500).optional(), key: z.string().min(1).max(40) }),
  z.object({ type: z.literal('select'), selector: z.string().min(1).max(500), value: z.string().max(500) }),
  z.object({ type: z.literal('wait'), ms: z.number().int().min(0).max(60000) }),
  z.object({ type: z.literal('scroll'), selector: z.string().max(500).optional(), x: z.number().min(-10000).max(10000).optional(), y: z.number().min(-10000).max(10000).optional() }),
  z.object({ type: z.literal('inspect'), selector: z.string().max(500).optional() }),
  z.object({ type: z.literal('screenshot') }),
]);

function reply(body: Record<string, unknown>, meta?: Record<string, unknown>) {
  const result: { content: { type: 'text'; text: string }[]; _meta?: Record<string, unknown> } = {
    content: [{ type: 'text', text: JSON.stringify(body) }],
  };
  if (meta) result._meta = meta;
  return result;
}

const fail = (motivo: string, extra: Record<string, unknown> = {}) => reply({ resultado: FAIL, motivo, ...extra });

export default defineTool({
  name: 'test_web',
  title: 'Probar una web',
  description: 'Abre la web de un espacio Depof en una vista previa viva. Después de que el usuario autorice, permite automatización del DOM mediante acciones estructuradas: click por selector/texto/coordenadas, fill, type, press, select, wait, scroll, inspect y screenshot. La app ejecuta estas acciones con APIs del navegador sobre la página real; no admite eval ni ejecución de código arbitrario. Después de cada acción captura la página y, si el cliente anuncia soporte para imágenes, envía la captura al contexto visual del modelo junto con un resumen técnico sin valores privados. La IA debe observar la imagen y el resultado antes de decidir la siguiente acción. Usa action=iniciar primero con autorizado=true y el user_name del dueño o colaborador aprobado; luego action=ejecutar con accion y la sesion más reciente.',
  inputSchema: {
    action: z.enum(['iniciar', 'ejecutar']).describe('iniciar abre la web; ejecutar realiza una acción estructurada en la página.'),
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().min(1).max(80).describe('Nombre de Depof del dueño o colaborador aprobado del espacio.'),
    autorizado: z.boolean().optional().describe('Para iniciar: true solo si el usuario autorizó probar la web.'),
    accion: actionSchema.optional().describe('Acción del navegador. Usa selectores CSS o texto visible; no envíes código JavaScript arbitrario.'),
    sesion: z.string().max(20000).optional().describe('Sesión devuelta por la llamada anterior de test_web.'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  ui: { app: testWebApp },
  handler: async ({ action, space_id, user_name, autorizado, accion, sesion }) => {
    try {
      const role = (await getSpaceRoles([space_id], user_name))[space_id] ?? 'visitor';
      if (role === 'visitor') return fail('No autorizado: test_web solo funciona en espacios donde user_name es el dueño o un colaborador aprobado.');

      let actions: TestWebAction[] = [];
      let current: TestWebAction | null = null;
      if (action === 'iniciar') {
        if (autorizado !== true) return fail('Falta la autorización: pregunta al usuario si autoriza probar la web y vuelve a llamar con autorizado=true.');
      } else {
        const session = sesion ? decodeSession(sesion) : null;
        if (!session || session.space_id !== space_id) return fail('Sesión no válida: empieza con action=iniciar.');
        current = accion ? validateTestWebAction(accion) : null;
        if (!current) return fail('Acción no válida. Usa una acción estructurada admitida.', { accion: accion ?? null, sesion });
        if (session.actions.length >= MAX_ACTIONS) return fail('La sesión llegó al límite de acciones: vuelve a iniciar.', { sesion });
        actions = session.actions;
      }

      const [space, files] = await Promise.all([getSpace(space_id), loadSpaceSources(space_id)]);
      const page = buildTestPage(files);
      if (!page) return fail('Este espacio no tiene ningún archivo .html para mostrar.');
      if (new TextEncoder().encode(page.html).length > MAX_PAGE_BYTES) return fail('La página pasa de 1 MB y no se puede mostrar en la vista previa.');
      const summary = summarizePage(page.html);

      if (current) actions = [...actions, current];
      const nextSession = encodeSession({ v: 2, space_id, actions });
      return reply({
        resultado: OK,
        accion: current ?? 'iniciar',
        espacio: space.name,
        archivo: page.entry,
        sesion: nextSession,
        pagina: summary,
        nota: page.note,
        vista: current
          ? 'La app ejecutará la acción en la página y enviará una captura al contexto visual si el cliente admite imágenes.'
          : 'Web cargada. La app capturará una imagen inicial y la enviará al contexto visual si el cliente admite imágenes.',
      }, { depof_test_web: { html: page.html, actions, space_name: space.name } });
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo probar la web.');
    }
  },
});
