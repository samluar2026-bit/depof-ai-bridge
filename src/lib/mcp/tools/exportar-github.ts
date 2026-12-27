import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { getSpace, loadSpaceSources } from '../../depof.server';
import { exportarGithubApp } from '../apps/exportar-github-view';

const FN = 'https://gcvxwimitqytrracyjlt.supabase.co/functions/v1/depof-github-export';
const REDIRECT_URI = 'https://depof.lovable.app/github/callback';

export default defineTool({
  name: 'exportar_github',
  title: 'Exportar espacio a GitHub',
  description: 'Exporta un espacio completo de Depof a un repositorio nuevo de GitHub. Capacidad: iniciar autorización OAuth, validar el state del callback, elegir nombre y visibilidad del repositorio, leer los archivos del espacio y transferir texto y archivos binarios conservados como base64. Flujo: action=autorizar devuelve el enlace oficial de GitHub y el state; después de autorizar, action=exportar valida code y code_state, exige confirmación explícita mediante autorizado=true y crea el repositorio. Devuelve propietario, nombre, URL y cantidad de archivos exportados. Usa la Edge Function oficial de Depof; los secretos OAuth permanecen en Supabase y el token se revoca al terminar. No exporta secretos ni archivos .env.',
  inputSchema: {
    action: z.enum(['autorizar', 'exportar']).describe('autorizar: genera el enlace OAuth. exportar: crea el repositorio después de autorizar.'),
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    action_state: z.string().uuid().optional().describe('State devuelto por action=autorizar.'),
    code: z.string().min(6).max(200).optional().describe('Código OAuth mostrado en la página callback.'),
    code_state: z.string().uuid().optional().describe('State mostrado junto al código en la página callback; debe coincidir con action_state.'),
    nombre_repo: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/).optional().describe('Nombre del nuevo repositorio.'),
    privado: z.boolean().default(false).describe('true para repositorio privado; false para público. Usa el mismo valor en autorizar y exportar.'),
    autorizado: z.boolean().default(false).describe('Debe ser true solo después de que el usuario confirme explícitamente la creación del repositorio.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  ui: { app: exportarGithubApp },
  handler: async ({ action, space_id, action_state, code, code_state, nombre_repo, privado, autorizado }) => {
    try {
      const space = await getSpace(space_id);
      if (action === 'autorizar') {
        const configResponse = await fetch(FN, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'config' }), signal: AbortSignal.timeout(15000),
        });
        const config = await configResponse.json().catch(() => ({})) as { ready?: boolean; clientId?: string };
        if (!configResponse.ok || !config.ready || !config.clientId) throw new Error('La app OAuth de GitHub de Depof no está configurada.');
        const state = randomUUID();
        const params = new URLSearchParams({
          client_id: config.clientId, redirect_uri: REDIRECT_URI,
          scope: privado ? 'repo' : 'public_repo', state, allow_signup: 'true',
        });
        return { content: [{ type: 'text', text: JSON.stringify({
          estado: 'esperando_autorizacion', espacio: space.name,
          url_autorizacion: 'https://github.com/login/oauth/authorize?' + params.toString(),
          state, instrucciones: 'Abre el enlace, autoriza Depof y copia el código y el state mostrados por la página de retorno. Luego confirma la exportación y llama action=exportar.',
        }) }] };
      }
      if (!autorizado) throw new Error('La exportación crea un repositorio nuevo. Pide confirmación explícita y vuelve a llamar con autorizado=true.');
      if (!action_state || !code || !code_state) throw new Error('Faltan action_state, code o code_state. Primero usa action=autorizar y completa el OAuth.');
      if (action_state !== code_state) throw new Error('El state del callback no coincide con el state generado. Cancela y vuelve a autorizar.');
      if (!nombre_repo || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(nombre_repo)) throw new Error('Indica un nombre válido para el repositorio.');
      const sourceFiles = await loadSpaceSources(space_id);
      if (!sourceFiles.length || sourceFiles.length > 1500) throw new Error('El espacio debe tener entre 1 y 1500 archivos exportables.');
      let total = 0;
      const files = sourceFiles.map(file => {
        const match = /^data:[^;,]+;base64,/i.exec(file.content);
        const content = match ? file.content.slice(match[0].length) : file.content;
        total += content.length;
        return { path: file.path, content, encoding: match ? 'base64' : 'utf-8' };
      });
      if (total > 40 * 1024 * 1024) throw new Error('El espacio supera el límite de 40 MB para exportar.');
      const response = await fetch(FN, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'export', code, redirectUri: REDIRECT_URI, repoName: nombre_repo,
          private: privado, description: space.name + ' — creado con Depof', files,
        }),
        signal: AbortSignal.timeout(120000),
      });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; owner?: string; repo?: string; url?: string; files?: number; error?: string };
      if (!response.ok || !data.ok || !data.url) throw new Error(data.error || 'La Edge Function no pudo completar la exportación.');
      return { content: [{ type: 'text', text: JSON.stringify({
        estado: 'exportado', propietario: data.owner, repositorio: data.repo,
        url: data.url, archivos: data.files, privado,
        mensaje: 'Repositorio creado y archivos enviados mediante la función oficial de exportación de Depof.',
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo exportar el espacio a GitHub.');
    }
  },
});
