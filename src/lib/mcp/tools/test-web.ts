import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles } from '../../depof.server';
import { testWebApp } from '../apps/test-web-view';
import { runInCloudBrowser } from '../../test-web-browser.server';
import {
  MAX_ACTIONS_PER_CALL, MAX_SESSION_ACTIONS, actionProblem, actionSchema, decodeSession, describeAction,
  encodeSession, totalWaitMs, type TestWebAction,
} from '../../test-web';

export const TEST_WEB_ORIGIN = 'https://depofmcp.lovable.app';
const MAX_SESSION_WAIT_MS = 20000;

type Block = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
const fail = (motivo: string, extra: Record<string, unknown> = {}) => ({ content: [{ type: 'text' as const, text: JSON.stringify({ resultado: 'fallo', motivo, ...extra }) }] });

interface PageResult {
  acciones?: { ok?: boolean }[];
  estado?: unknown;
  consola?: { nivel?: string }[];
  red?: unknown[];
  dialogos?: unknown[];
  error?: string;
}

export default defineTool({
  name: 'test_web',
  title: 'Probar una web',
  description: 'Probar una web: abre la web de un espacio de depof en un navegador real (HTML, CSS, JS, React/JSX/TSX, Vue, Svelte, Preact, Lit y Python como en depof), hace acciones reales (clic, escribir en campos, teclas como la barra espaciadora, esperar, scroll, hover, seleccionar, navegar, ejecutar JavaScript) y devuelve, en cada llamada, una CAPTURA actualizada de la web y el resultado real de cada acción: qué texto apareció o desapareció, errores de consola, peticiones de red y diálogos. Si el resultado de una acción es "fallo", léelo: dice el motivo real (por ejemplo, el botón no existe). Flujo: 1) pide al usuario que autorice la prueba y su nombre de depof (dueño o colaborador aprobado); 2) llama sin sesion con autorizado=true (puedes incluir acciones); 3) sigue llamando con la "sesion" que devuelve cada respuesta y nuevas acciones. objetivo acepta un selector CSS o el texto visible, etiqueta o placeholder. Ejemplos: {"tipo":"click","objetivo":"Pedir café"}, {"tipo":"escribir","objetivo":"Tu nombre","texto":"Ana","enter":true}, {"tipo":"tecla","texto":"Space"}, {"tipo":"esperar","ms":3000}.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de depof.'),
    user_name: z.string().min(1).max(80).describe('Nombre de depof del dueño o de un colaborador aprobado del espacio.'),
    autorizado: z.boolean().optional().describe('Al empezar (sin sesion): true solo si el usuario autorizó probar la web.'),
    sesion: z.string().max(30000).optional().describe('La "sesion" devuelta por la llamada anterior de test_web. Omítela para empezar de cero.'),
    acciones: z.array(actionSchema).max(MAX_ACTIONS_PER_CALL).optional().describe('Acciones reales a hacer en orden (máx. 10 por llamada).'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  ui: { app: testWebApp },
  handler: async ({ space_id, user_name, autorizado, sesion, acciones }, ctx) => {
    try {
      const role = (await getSpaceRoles([space_id], user_name))[space_id] ?? 'visitor';
      if (role === 'visitor') return fail('No autorizado: test_web solo funciona en espacios donde user_name es el dueño o un colaborador aprobado.');
      let previous: TestWebAction[] = [];
      if (sesion) {
        const session = decodeSession(sesion);
        if (!session || session.space_id !== space_id) return fail('Sesión no válida para este espacio: llama sin sesion para empezar de nuevo.');
        previous = session.actions;
      } else if (autorizado !== true) {
        return fail('Falta la autorización: pregunta al usuario si autoriza probar la web y llama con autorizado=true.');
      }
      const added = acciones ?? [];
      for (const [i, a] of added.entries()) {
        const problem = actionProblem(a);
        if (problem) return fail(`Acción ${i + 1}: ${problem}`, { sesion: sesion ?? null });
      }
      const all = [...previous, ...added];
      if (all.length > MAX_SESSION_ACTIONS) return fail(`La sesión llegó a ${MAX_SESSION_ACTIONS} acciones. Empieza una nueva (sin sesion) e incluye solo los pasos necesarios para volver al punto actual.`, { sesion: sesion ?? null });
      if (totalWaitMs(all) > MAX_SESSION_WAIT_MS) return fail(`Las esperas de la sesión suman más de ${MAX_SESSION_WAIT_MS / 1000} s. Empieza una nueva sesión o usa esperas más cortas.`, { sesion: sesion ?? null });

      const space = await getSpace(space_id);
      const token = encodeSession({ v: 2, space_id, actions: all });
      const renderUrl = `${TEST_WEB_ORIGIN}/api/test-web/render?s=${token}`;
      await ctx.progress({ progress: 0, total: 1, message: 'Abriendo la web en un navegador real…' }).catch(() => {});
      const run = await runInCloudBrowser(renderUrl, totalWaitMs(all));
      await ctx.progress({ progress: 1, total: 1, message: 'Listo' }).catch(() => {});

      const meta = { depof_test_web: { live_url: `${renderUrl}&live=1`, space_name: space.name, cloud: run.ok && !!run.result, previous: previous.length } };
      const content: Block[] = [];
      if (run.ok && run.result) {
        const page = run.result as PageResult;
        const mine = (page.acciones ?? []).slice(previous.length);
        const allOk = mine.every(a => a.ok);
        content.push({ type: 'text', text: JSON.stringify({
          resultado: page.error ? 'fallo' : allOk ? 'ok' : 'fallo',
          espacio: space.name,
          acciones: mine,
          pasos_anteriores_repetidos: previous.length,
          estado: page.estado,
          errores_consola: (page.consola ?? []).filter(c => c.nivel === 'error'),
          consola: (page.consola ?? []).slice(-15),
          red: page.red,
          dialogos: page.dialogos,
          error_pagina: page.error ?? null,
          sesion: token,
          motor: run.engine,
          nota: 'Cada llamada repite los pasos anteriores desde cero en un navegador limpio y luego hace las nuevas acciones. La captura adjunta es la web después de la última acción.',
        }) });
        if (run.screenshot) content.push({ type: 'image', data: run.screenshot.data, mimeType: run.screenshot.mimeType });
      } else {
        content.push({ type: 'text', text: JSON.stringify({
          resultado: 'fallo',
          motivo: `El navegador en la nube no pudo ejecutar la web: ${run.ok ? 'la página no terminó de cargar.' : run.error}`,
          acciones_pedidas: added.map(describeAction),
          sesion: token,
          vista_en_vivo: `${renderUrl}&live=1`,
          nota: 'Si tu cliente muestra la vista de test_web, la web se ejecuta ahí de verdad y su resultado real llegará como contexto. Si no, vuelve a intentarlo más tarde.',
        }) });
      }
      return { content, _meta: meta };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo probar la web.');
    }
  },
});
