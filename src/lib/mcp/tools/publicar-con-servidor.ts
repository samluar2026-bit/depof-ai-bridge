import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { publishStatus, publishWithServer } from '../../nextjs-server.server';
import { saveDepofEnvVar } from '../../depof-serverfn.server';

export default defineTool({
  name: 'publicar_con_servidor',
  title: 'Publicar con servidor',
  description: 'Publica proyectos Next.js con servidor real en GitHub + Vercel y guarda o actualiza variables secretas de entorno del espacio mediante Depof oficial. action=guardar_variable guarda una variable indicando nombre_variable y valor_variable; solo el dueño puede hacerlo y requiere autorizado=true tras confirmación explícita del usuario. Las variables se guardan en la base oficial de Depof, nunca en GitHub, archivos .env, logs ni respuestas. La respuesta solo confirma el nombre guardado, nunca el valor. action=publicar consulta las variables guardadas y aplica DepofEnv automáticamente durante el build de Vercel. action=estado consulta una publicación iniciada. Antes de publicar: el espacio debe ser Next.js; ejecuta copila_nextjs action=compilar y corrige errores; pide confirmación explícita, dominio y user_name; llama con autorizado=true. Si queda pendiente, consulta action=estado con el mismo project_id y started_at. No afirmes que faltan variables sin confirmación del servidor oficial.',
  inputSchema: {
    action: z.enum(['publicar', 'estado', 'guardar_variable']).describe('publicar: inicia la publicación. estado: consulta una publicación ya iniciada. guardar_variable: guarda una variable secreta en Depof (solo dueño).'),
    space_id: z.uuid().describe('UUID del espacio.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre de depof; para guardar_variable debe ser el dueño.'),
    dominio: z.string().trim().min(1).max(120).optional().describe('Para publicar: nombre del dominio en Vercel, por ejemplo mi-web (queda mi-web.vercel.app).'),
    autorizado: z.boolean().default(false).describe('Para publicar o guardar_variable: true solo si el usuario confirmó explícitamente esa acción.'),
    esperar_segundos: z.number().int().min(0).max(50).default(45).describe('Para publicar: segundos que se espera a Vercel antes de responder.'),
    project_id: z.string().trim().min(1).max(200).optional().describe('Para estado: project_id devuelto al publicar.'),
    started_at: z.number().int().positive().optional().describe('Para estado: started_at devuelto al publicar.'),
    nombre_variable: z.string().trim().min(1).max(64).optional().describe('Para guardar_variable: nombre de la variable, en MAYÚSCULAS (ej. OPENROUTER_API_KEY).'),
    valor_variable: z.string().min(1).max(8000).optional().describe('Para guardar_variable: valor secreto. Se envía al servidor oficial y nunca se devuelve.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, space_id, user_name, dominio, autorizado, esperar_segundos, project_id, started_at, nombre_variable, valor_variable }) => {
    try {
      if (action === 'guardar_variable') {
        if (!autorizado) throw new Error('Guardar la variable requiere confirmación explícita del usuario; vuelve a llamar con autorizado=true.');
        if (!nombre_variable || valor_variable === undefined) throw new Error('Para guardar_variable indica nombre_variable y valor_variable.');
        const saved = await saveDepofEnvVar(space_id, user_name, nombre_variable, valor_variable);
        return { content: [{ type: 'text', text: JSON.stringify({ estado: 'guardada', nombre: saved.name, mensaje: 'Depof confirmó que la variable quedó guardada. El valor secreto no se devuelve.' }) }] };
      }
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
