import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace } from '../../depof.server';

const REST = 'https://gcvxwimitqytrracyjlt.supabase.co/rest/v1';
// Es la misma clave publicable que Depof utiliza en el navegador para depof.auth.
const KEY = 'sb_publishable_QKh21pteda4AGgpd2Y3Kkw_1gfc_1rh';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${REST}/${path}`, {
    ...init,
    headers: {
      apikey: KEY,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
      ? body.message
      : `La base de datos de depof respondió con un error (${response.status}).`;
    throw new Error(message);
  }
  return body as T;
}

async function getAuthEnabled(spaceId: string) {
  const rows = await request<{ enabled: boolean }[]>(
    `depof_auth_settings?select=enabled&space_id=eq.${encodeURIComponent(spaceId)}`,
  );
  return rows[0]?.enabled === true;
}

async function setAuthEnabled(spaceId: string, enabled: boolean) {
  return request<boolean>('rpc/depof_auth_set_enabled', {
    method: 'POST',
    body: JSON.stringify({ p_space_id: spaceId, p_enabled: enabled }),
  });
}

export default defineTool({
  name: 'activa_depof_auth',
  title: 'Activa Depof Auth',
  description: 'Activa o desactiva depof.auth en un espacio de Depof, usando la misma función depof_auth_set_enabled que usa el editor. No necesita user_name. Funciona con espacios públicos accesibles por el MCP. IMPORTANTE: activar Auth NO publica la web. Después todavía hay que publicar el espacio para que Auth funcione en la web pública /p/<dominio>; no se aplica a la vista previa del editor.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof, obtenido con list_spaces o get_space.'),
    enabled: z.boolean().describe('true para activar depof.auth; false para desactivarlo.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async ({ space_id, enabled }) => {
    try {
      const space = await getSpace(space_id);
      await setAuthEnabled(space_id, enabled);
      const current = await getAuthEnabled(space_id);
      if (current !== enabled) throw new Error('Depof no confirmó el cambio de estado de Auth.');
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            space_id,
            space_name: space.name,
            enabled: current,
            message: enabled
              ? 'depof.auth está activado. IMPORTANTE: todavía falta publicar la web para que Auth funcione en la web pública (/p/<dominio>). Activarlo no publica el espacio y no afecta a la vista previa del editor.'
              : 'depof.auth está desactivado.',
          }),
        }],
      };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo cambiar depof.auth.');
    }
  },
});
