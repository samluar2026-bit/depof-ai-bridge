import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { callDepofServerFn } from '../../depof-serverfn.server';

// Reutiliza edgeAdmin, la misma función de servidor del panel Edge Functions / Edge Secrets de Depof.
// El servidor oficial comprueba que user_name sea el dueño o un colaborador aprobado.
const EDGE_ADMIN = process.env['DEPOF_FN_EDGE_ADMIN'] || '93a9bcfc55f9c601bca2005005698ecee331d78a52185ab518334ef73b3b9b21';
const RUN_BASE = 'https://gcvxwimitqytrracyjlt.supabase.co/functions/v1/depof-edge-run';
type Fn = { id: string; name: string; code: string; status: string; deployed_at: string | null; updated_at: string; updated_by: string | null };
type Sec = { id: string; name: string; updated_at: string };

async function edge<T>(spaceId: string, user: string, op: Record<string, unknown>): Promise<T> {
  const r = await callDepofServerFn<{ error?: string } & T>(EDGE_ADMIN, { spaceId, user, op });
  if (r && typeof r === 'object' && r.error) throw new Error(r.error);
  return r;
}

export default defineTool({
  name: 'depof_edge',
  title: 'Edge Functions y Edge Secrets de Depof',
  description: 'Gestiona las Edge Functions y los Edge Secrets de la base de datos de un espacio, con el mismo servidor del panel Edge de Depof. Solo el dueño o un colaborador aprobado (lo valida el servidor oficial). Acciones: listar (funciones con su código y estado, y nombres de secretos; los valores nunca se devuelven), guardar_funcion (crea o actualiza; formato: export default async (req, env) => { … }, sin import, usa fetch y env.NOMBRE_SECRETO), desplegar (publica la versión guardada), probar_funcion (llama a la función desplegada en su URL real), borrar_funcion, guardar_secreto (crea o actualiza un secreto), borrar_secreto. Guardar, desplegar y borrar requieren confirmación explícita del usuario y autorizado=true; borrar es irreversible. Nunca escribas valores de secretos en archivos del espacio ni los repitas en la respuesta.',
  inputSchema: {
    action: z.enum(['listar', 'guardar_funcion', 'desplegar', 'probar_funcion', 'borrar_funcion', 'guardar_secreto', 'borrar_secreto']),
    space_id: z.uuid().describe('UUID del espacio.'),
    user_name: z.string().trim().min(1).max(100).describe('Nombre de depof del dueño o colaborador aprobado.'),
    nombre: z.string().trim().min(1).max(64).optional().describe('Función: minúsculas, números y guiones (ej. enviar-correo). Secreto: MAYÚSCULAS, números y _ (ej. RESEND_API_KEY).'),
    codigo: z.string().max(100000).optional().describe('Para guardar_funcion: código completo de la función.'),
    valor: z.string().min(1).max(8192).optional().describe('Para guardar_secreto: valor secreto; nunca se devuelve.'),
    metodo: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET').describe('Para probar_funcion.'),
    cuerpo: z.string().max(100000).optional().describe('Para probar_funcion: cuerpo de la petición (JSON o texto).'),
    autorizado: z.boolean().default(false).describe('true solo si el usuario confirmó explícitamente guardar, desplegar o borrar.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, space_id, user_name, nombre, codigo, valor, metodo, cuerpo, autorizado }) => {
    try {
      const reply = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });
      const list = () => edge<{ functions: Fn[]; secrets: Sec[] }>(space_id, user_name, { action: 'list' });
      const findFn = async () => {
        if (!nombre) throw new Error('Indica el nombre de la función.');
        const fn = (await list()).functions.find((f) => f.name === nombre);
        if (!fn) throw new Error(`No existe la función «${nombre}» en este espacio. Usa action=listar.`);
        return fn;
      };
      if (action === 'listar') {
        const r = await list();
        return reply({
          funciones: r.functions.map((f) => ({ nombre: f.name, estado: f.status, desplegada: f.deployed_at, actualizada: f.updated_at, por: f.updated_by, url: `${RUN_BASE}/${space_id}/${f.name}`, codigo: f.code })),
          secretos: r.secrets.map((s) => ({ nombre: s.name, actualizado: s.updated_at })),
          nota: 'Los valores de los secretos nunca se devuelven.',
        });
      }
      if (action === 'probar_funcion') {
        const fn = await findFn();
        if (fn.status === 'pendiente') throw new Error(`La función «${fn.name}» todavía no está desplegada. Usa action=desplegar.`);
        const t0 = Date.now();
        const res = await fetch(`${RUN_BASE}/${space_id}/${fn.name}`, { method: metodo, headers: cuerpo ? { 'content-type': 'application/json' } : {}, ...(cuerpo && metodo !== 'GET' ? { body: cuerpo } : {}), signal: AbortSignal.timeout(30000) });
        const text = await res.text();
        return reply({ funcion: fn.name, estado_version: fn.status, status: res.status, ms: Date.now() - t0, content_type: res.headers.get('content-type'), respuesta: text.slice(0, 20000), recortada: text.length > 20000,
          aviso: fn.status === 'no_actualizada' ? 'Se probó la última versión DESPLEGADA; hay cambios guardados sin desplegar.' : undefined });
      }
      if (!autorizado) throw new Error('Esta acción cambia el espacio: confírmala con el usuario y vuelve a llamar con autorizado=true.');
      if (action === 'guardar_funcion') {
        if (!nombre || codigo === undefined) throw new Error('Indica nombre y codigo.');
        const prev = (await list()).functions.find((f) => f.name === nombre);
        const r = await edge<{ id?: string }>(space_id, user_name, { action: 'save_function', ...(prev ? { id: prev.id } : {}), name: nombre, code: codigo });
        return reply({ estado: prev ? 'actualizada' : 'creada', nombre, id: r.id, mensaje: 'Guardada. Usa action=desplegar para que la URL use esta versión.' });
      }
      if (action === 'desplegar') {
        const fn = await findFn();
        await edge(space_id, user_name, { action: 'deploy', id: fn.id });
        return reply({ estado: 'desplegada', nombre: fn.name, url: `${RUN_BASE}/${space_id}/${fn.name}` });
      }
      if (action === 'borrar_funcion') {
        const fn = await findFn();
        await edge(space_id, user_name, { action: 'delete_function', id: fn.id });
        return reply({ estado: 'borrada', nombre: fn.name });
      }
      if (!nombre) throw new Error('Indica el nombre del secreto.');
      if (action === 'guardar_secreto') {
        if (!valor) throw new Error('Indica el valor del secreto.');
        await edge(space_id, user_name, { action: 'set_secret', name: nombre, value: valor });
        return reply({ estado: 'guardado', nombre, mensaje: 'Secreto guardado. Las funciones lo leen con env.' + nombre + '. El valor no se devuelve.' });
      }
      const sec = (await list()).secrets.find((s) => s.name === nombre);
      if (!sec) throw new Error(`No existe el secreto «${nombre}».`);
      await edge(space_id, user_name, { action: 'delete_secret', id: sec.id });
      return reply({ estado: 'borrado', nombre });
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo usar Edge.');
    }
  },
});
