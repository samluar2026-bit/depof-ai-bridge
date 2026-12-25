import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { publishStatus, publishWithServer } from '../../nextjs-server.server';
import { createDepofEnvVar, deleteDepofEnvVar, listDepofEnvVars, saveDepofEnvVar } from '../../depof-serverfn.server';

export default defineTool({
  name: 'publicar_con_servidor',
  title: 'Publicar con servidor',
  description: 'Publica proyectos Next.js de un espacio de Depof con servidor real (GitHub + Vercel, igual que el botón «Publicar con servidor») y gestiona las variables de entorno secretas del espacio en el servidor oficial de Depof. Acciones de variables: crear_variable crea una variable nueva (falla si ya existe); guardar_variable crea o actualiza su valor; eliminar_variable la borra por nombre (irreversible); listar_variables muestra solo los nombres y fechas, nunca los valores. Crear, guardar y eliminar son solo para el dueño y requieren autorizado=true tras confirmación explícita del usuario; listar lo puede usar el dueño o un colaborador aprobado. Los valores se guardan en la base oficial de Depof, nunca en GitHub, archivos .env, logs ni respuestas. Acciones de publicación: publicar compila de nuevo, sube a GitHub, conecta con Vercel y aplica DepofEnv automáticamente (las variables guardadas llegan al build con depof-env.mjs, sin subir valores); estado consulta una publicación iniciada con el mismo project_id y started_at. Antes de publicar: el espacio debe ser Next.js (copila_nextjs action=crear), compila con copila_nextjs action=compilar y corrige errores, pide confirmación, dominio y user_name y llama con autorizado=true. No afirmes que faltan variables sin usar listar_variables o sin confirmación del servidor oficial.',
  inputSchema: {
    action: z.enum(['publicar', 'estado', 'crear_variable', 'guardar_variable', 'eliminar_variable', 'listar_variables']).describe('publicar: inicia la publicación. estado: consulta una publicación ya iniciada. crear_variable: crea una variable nueva (solo dueño). guardar_variable: crea o actualiza una variable (solo dueño). eliminar_variable: borra una variable por nombre (solo dueño). listar_variables: nombres de las variables, sin valores.'),
    space_id: z.uuid().describe('UUID del espacio.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre de depof; para crear, guardar o eliminar variables debe ser el dueño.'),
    dominio: z.string().trim().min(1).max(120).optional().describe('Para publicar: nombre del dominio en Vercel, por ejemplo mi-web (queda mi-web.vercel.app).'),
    autorizado: z.boolean().default(false).describe('Para publicar, crear_variable, guardar_variable o eliminar_variable: true solo si el usuario confirmó explícitamente esa acción.'),
    esperar_segundos: z.number().int().min(0).max(50).default(45).describe('Para publicar: segundos que se espera a Vercel antes de responder.'),
    project_id: z.string().trim().min(1).max(200).optional().describe('Para estado: project_id devuelto al publicar.'),
    started_at: z.number().int().positive().optional().describe('Para estado: started_at devuelto al publicar.'),
    nombre_variable: z.string().trim().min(1).max(64).optional().describe('Para crear_variable, guardar_variable o eliminar_variable: nombre de la variable, en MAYÚSCULAS (ej. OPENROUTER_API_KEY).'),
    valor_variable: z.string().min(1).max(8000).optional().describe('Para crear_variable o guardar_variable: valor secreto. Se envía al servidor oficial y nunca se devuelve.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, space_id, user_name, dominio, autorizado, esperar_segundos, project_id, started_at, nombre_variable, valor_variable }) => {
    try {
      const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });
      if (action === 'listar_variables') {
        const { vars, owner } = await listDepofEnvVars(space_id, user_name);
        return reply({ estado: 'ok', total: vars.length, variables: vars.map((v) => ({ nombre: v.name, creada: v.created_at })), eres_dueno: owner, mensaje: vars.length ? 'Solo se muestran los nombres; los valores nunca se devuelven.' : 'Depof confirma que este espacio no tiene variables guardadas.' });
      }
      if (action === 'crear_variable' || action === 'guardar_variable' || action === 'eliminar_variable') {
        const verbo = action === 'crear_variable' ? 'Crear' : action === 'guardar_variable' ? 'Guardar' : 'Eliminar';
        if (!autorizado) throw new Error(`${verbo} la variable requiere confirmación explícita del usuario; vuelve a llamar con autorizado=true.`);
        if (!nombre_variable) throw new Error('Indica nombre_variable.');
        if (action === 'eliminar_variable') {
          await deleteDepofEnvVar(space_id, user_name, nombre_variable);
          return reply({ estado: 'eliminada', nombre: nombre_variable, mensaje: 'Depof confirmó que la variable se eliminó. Vuelve a publicar para que el cambio llegue a la web.' });
        }
        if (valor_variable === undefined) throw new Error(`Para ${action} indica nombre_variable y valor_variable.`);
        const saved = action === 'crear_variable'
          ? await createDepofEnvVar(space_id, user_name, nombre_variable, valor_variable)
          : await saveDepofEnvVar(space_id, user_name, nombre_variable, valor_variable);
        return reply({ estado: action === 'crear_variable' ? 'creada' : 'guardada', nombre: saved.name, mensaje: 'Depof confirmó la variable. El valor secreto no se devuelve. Vuelve a publicar para que la web la use.' });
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
