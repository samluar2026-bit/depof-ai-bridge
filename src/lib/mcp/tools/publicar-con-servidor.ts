import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { publishStatus, publishWithServer } from '../../nextjs-server.server';

export default defineTool({
  name: 'publicar_con_servidor',
  title: 'Publicar con servidor',
  description: 'Publica un espacio Next.js de depof con servidor real, igual que el botón «Publicar con servidor» de depof: sube el proyecto a GitHub, lo conecta con Vercel, espera la compilación y devuelve el enlace público https://{dominio}.vercel.app. INTEGRACIÓN DEPOFENV OBLIGATORIA: esta publicación llama a la función oficial publishSpaceToGithub de Depof, que consulta las variables guardadas para ese space_id; si existen, añade automáticamente depof-env.mjs al proyecto y modifica el script build para ejecutar node depof-env.mjs antes de next build. Durante el build, ese script obtiene las variables desde el endpoint oficial de Depof usando la identidad OIDC de Vercel. No crees un .env, no subas valores secretos a GitHub y no pidas ni expongas las claves en el MCP. LÍMITES DE ESTA HERRAMIENTA: no crea, edita, elimina ni administra variables; tampoco recibe nombres ni valores de variables. Si el usuario pide crear o cambiar variables, explica que debe guardarlas primero desde la gestión de variables de Depof y no inventes una herramienta o una operación para hacerlo. IMPORTANTE SOBRE LA DETECCIÓN: no afirmes que el espacio no tiene variables ni que faltan cuando no puedes inspeccionarlas desde el MCP. La función oficial de Depof comprueba las variables guardadas durante la publicación y aplica DepofEnv automáticamente cuando corresponda. Solo comunica que no hay variables si la respuesta oficial lo confirma explícitamente. INSTRUCCIONES ANTES DE PUBLICAR: 1) el espacio debe ser Next.js: si no lo es, usa copila_nextjs action=crear; 2) ejecuta copila_nextjs action=compilar y corrige todos los errores; 3) pide al usuario que confirme la publicación, el dominio y su user_name (dueño o colaborador aprobado). Esta herramienta vuelve a compilar y no publica si hay errores. Si responde estado=pendiente o compilando, llama con action=estado, el mismo project_id y started_at hasta obtener el enlace.',
  inputSchema: {
    action: z.enum(['publicar', 'estado']).describe('publicar: inicia la publicación. estado: consulta una publicación ya iniciada.'),
    space_id: z.uuid().describe('UUID del espacio.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre de depof del dueño o de un colaborador aprobado.'),
    dominio: z.string().trim().min(1).max(120).optional().describe('Para publicar: nombre del dominio en Vercel, por ejemplo mi-web (queda mi-web.vercel.app).'),
    autorizado: z.boolean().default(false).describe('Para publicar: true solo si el usuario confirmó explícitamente esta publicación.'),
    esperar_segundos: z.number().int().min(0).max(50).default(45).describe('Para publicar: segundos que se espera a Vercel antes de responder.'),
    project_id: z.string().trim().min(1).max(200).optional().describe('Para estado: project_id devuelto al publicar.'),
    started_at: z.number().int().positive().optional().describe('Para estado: started_at devuelto al publicar.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, space_id, user_name, dominio, autorizado, esperar_segundos, project_id, started_at }) => {
    try {
      if (action === 'estado') {
        if (!project_id || !started_at) throw new Error('Para action=estado pasa project_id y started_at devueltos al publicar.');
        return { content: [{ type: 'text', text: JSON.stringify(await publishStatus(space_id, user_name, project_id, started_at)) }] };
      }
      if (!autorizado) throw new Error('Publicación no autorizada: confirma con el usuario el espacio, el dominio y llama con autorizado=true.');
      if (!dominio) throw new Error('Indica el dominio para Vercel, por ejemplo mi-web.');
      return { content: [{ type: 'text', text: JSON.stringify(await publishWithServer(space_id, user_name, dominio, esperar_segundos)) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo publicar con servidor.');
    }
  },
});
