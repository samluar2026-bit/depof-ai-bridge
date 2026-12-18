import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles, loadSpaceSources } from '../../depof.server';
import { testWebApp } from '../apps/test-web-view';
import {
  FAIL, MAX_SESSION_COMMANDS, OK, TEST_WEB_COMMANDS, buildTestPage, decodeSession, encodeSession,
  fieldExists, formatCommand, parseTestWebCommand, summarizePage, toqueTargetExists, type TestWebCommand,
} from '../../test-web';

const MAX_PAGE_BYTES = 1024 * 1024;

function reply(body: Record<string, unknown>, meta?: Record<string, unknown>) {
  const result: { content: { type: 'text'; text: string }[]; _meta?: Record<string, unknown> } = {
    content: [{ type: 'text', text: JSON.stringify({ ...body, comandos_disponibles: TEST_WEB_COMMANDS }) }],
  };
  if (meta) result._meta = meta;
  return result;
}

const fail = (motivo: string, extra: Record<string, unknown> = {}) => reply({ resultado: FAIL, motivo, ...extra });

export default defineTool({
  name: 'test_web',
  title: 'Probar una web',
  description: 'Probar una web: abre la web de un espacio de depof en una vista previa en vivo (iframe), muestra debajo un resumen completo de lo visible y envía ese resumen actualizado al contexto de la IA. Incluye texto, encabezados, botones, enlaces, campos sin valores privados, imágenes, recursos cargados y errores detectados. La IA puede analizar el resumen para diagnosticar problemas. La controla SOLO con comandos fijos. Comandos disponibles (no uses ningún otro): "depof toque <texto del botón o enlace>" pulsa ese botón; "depof slep <segundos 1-60>" espera ese tiempo mirando la web sin poder controlarla y luego devuelve lo que cambió (por ejemplo, esperar un café); "depof tiempo" activa la vista en tiempo real a 5 fps en lugar de capturas; "depof barra" pulsa la barra espaciadora en la web (por ejemplo, para saltar en un juego o pulsar el botón enfocado); "depof escribir \"<nombre de la casilla>\" <texto>" escribe ese texto en la casilla (se busca por placeholder, name, id o etiqueta; el nombre va entre comillas). Cada comando fijo responde "ok server"; un comando que no es fijo o que falla responde "fallo no server". Primero action=iniciar con autorizado=true (el usuario debe autorizar la prueba) y el user_name del dueño o de un colaborador aprobado; después action=comando con la sesion que devuelve cada respuesta.',
  inputSchema: {
    action: z.enum(['iniciar', 'comando']).describe('iniciar abre la web; comando ejecuta uno de los comandos fijos.'),
    space_id: z.uuid().describe('UUID del espacio de depof.'),
    user_name: z.string().min(1).max(80).describe('Nombre de depof del dueño o de un colaborador aprobado del espacio.'),
    autorizado: z.boolean().optional().describe('Para iniciar: true solo si el usuario autorizó probar la web.'),
    comando: z.string().max(700).optional().describe('Para action=comando: exactamente uno de "depof toque <texto>", "depof slep <segundos>", "depof tiempo", "depof barra" o "depof escribir \"<casilla>\" <texto>".'),
    sesion: z.string().max(20000).optional().describe('Para action=comando: el valor sesion de la respuesta anterior de test_web.'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  ui: { app: testWebApp },
  handler: async ({ action, space_id, user_name, autorizado, comando, sesion }) => {
    try {
      const role = (await getSpaceRoles([space_id], user_name))[space_id] ?? 'visitor';
      if (role === 'visitor') return fail('No autorizado: test_web solo funciona en espacios donde user_name es el dueño o un colaborador aprobado.');

      let commands: TestWebCommand[] = [];
      let current: TestWebCommand | null = null;
      if (action === 'iniciar') {
        if (autorizado !== true) return fail('Falta la autorización: pregunta al usuario si autoriza probar la web y vuelve a llamar con autorizado=true.');
      } else {
        const session = sesion ? decodeSession(sesion) : null;
        if (!session || session.space_id !== space_id) return fail('Sesión no válida: empieza con action=iniciar.');
        current = comando ? parseTestWebCommand(comando) : null;
        if (!current) return fail('Ese comando no es fijo. Usa solo los comandos disponibles.', { comando: comando ?? null, sesion });
        if (session.commands.length >= MAX_SESSION_COMMANDS) return fail('La sesión llegó al límite de comandos: vuelve a iniciar.', { sesion });
        commands = session.commands;
      }

      const [space, files] = await Promise.all([getSpace(space_id), loadSpaceSources(space_id)]);
      const page = buildTestPage(files);
      if (!page) return fail('Este espacio no tiene ningún archivo .html para mostrar.');
      if (new TextEncoder().encode(page.html).length > MAX_PAGE_BYTES) return fail('La página pasa de 1 MB y no se puede mostrar en la vista previa.');
      const summary = summarizePage(page.html);

      if (current?.cmd === 'toque' && !toqueTargetExists(current.target, summary, files)) {
        return fail(`No hay ningún botón o enlace "${current.target}" en esta web.`, { comando: formatCommand(current), sesion, pagina: summary });
      }
      if (current?.cmd === 'escribir' && !fieldExists(current.field, summary, files)) {
        return fail(`No hay ninguna casilla "${current.field}" en esta web.`, { comando: formatCommand(current), sesion, pagina: summary });
      }
      if (current?.cmd === 'slep') await new Promise(resolve => setTimeout(resolve, current.seconds * 1000));
      if (current) commands = [...commands, current];

      const nextSession = encodeSession({ v: 1, space_id, commands });
      const done = current ? formatCommand(current) : 'iniciar';
      return reply({
        resultado: OK,
        comando: done,
        espacio: space.name,
        archivo: page.entry,
        sesion: nextSession,
        pagina: summary,
        nota: page.note,
        vista: current?.cmd === 'slep'
          ? `Esperé ${current.seconds} s. La vista en vivo repite la sesión y envía el estado actualizado de la web.`
          : current?.cmd === 'tiempo'
            ? 'Vista en tiempo real activada a 5 fps: el estado de la web se actualiza solo mientras cambia.'
            : 'La vista previa en vivo muestra la web y envía su estado real (texto, botones y campos) cuando termina cada comando.',
      }, { depof_test_web: { html: page.html, commands, space_name: space.name } });
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo probar la web.');
    }
  },
});
