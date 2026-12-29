import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { callDepofServerFn } from '../../depof-serverfn.server';

// Reutiliza httpProbe, el servidor del botón «Probar API» de Depof: bloquea direcciones privadas,
// sigue redirecciones de forma segura y evita problemas de CORS.
const HTTP_PROBE = process.env['DEPOF_FN_HTTP_PROBE'] || '9f96aabd1089ea84428db03500031134f033f54589a6639c96b3aa62947035bf';
type Probe = { ok: boolean; error?: string; status?: number; statusText?: string; ms: number; headers?: [string, string][]; body?: string; size?: number; truncated?: boolean; finalUrl?: string; redirects?: string[] };

export default defineTool({
  name: 'probar_api',
  title: 'Probar API',
  description: 'Envía una petición HTTP real a una API pública con el mismo servidor del botón «Probar API» de Depof y devuelve estado, tiempo, cabeceras y cuerpo. Sirve para comprobar endpoints de la web del usuario, de sus Edge Functions o de APIs externas. Bloquea direcciones privadas/locales. GET, HEAD y OPTIONS se pueden usar libremente; POST, PUT, PATCH y DELETE pueden cambiar datos en el otro servicio: confirma con el usuario y envía autorizado=true. No pongas claves secretas del usuario en las cabeceras salvo que él las pase explícitamente para esta prueba, y nunca las repitas en la respuesta.',
  inputSchema: {
    url: z.string().trim().min(1).max(4000).describe('URL completa https://…'),
    metodo: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']).default('GET'),
    cabeceras: z.record(z.string().max(200), z.string().max(8000)).optional().describe('Cabeceras, por ejemplo {"content-type":"application/json"}.'),
    cuerpo: z.string().max(1024 * 1024).optional().describe('Cuerpo de la petición (solo POST, PUT, PATCH, DELETE).'),
    autorizado: z.boolean().default(false).describe('Obligatorio true para POST, PUT, PATCH o DELETE tras confirmación del usuario.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ url, metodo, cabeceras, cuerpo, autorizado }) => {
    try {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(metodo) && !autorizado) throw new Error(`${metodo} puede cambiar datos en ese servicio: confírmalo con el usuario y vuelve a llamar con autorizado=true.`);
      const headers = Object.entries(cabeceras ?? {}).slice(0, 40);
      const canBody = !['GET', 'HEAD', 'OPTIONS'].includes(metodo);
      const r = await callDepofServerFn<Probe>(HTTP_PROBE, { url, method: metodo, headers, ...(canBody && cuerpo !== undefined ? { body: cuerpo } : {}) }, 45000);
      if (!r.ok && r.error) throw new Error(r.error);
      const body = r.body ?? '';
      return { content: [{ type: 'text' as const, text: JSON.stringify({
        status: r.status, status_text: r.statusText, ms: r.ms, url_final: r.finalUrl, redirecciones: r.redirects ?? [],
        cabeceras: Object.fromEntries((r.headers ?? []).filter(([k]) => !/^set-cookie$/i.test(k))), tamano: r.size,
        cuerpo: body.slice(0, 30000), recortado: !!r.truncated || body.length > 30000,
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo probar la API.');
    }
  },
});
