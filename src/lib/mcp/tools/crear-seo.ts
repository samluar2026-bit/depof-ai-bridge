import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles } from '../../depof.server';

const REST = 'https://gcvxwimitqytrracyjlt.supabase.co/rest/v1';
// Misma clave publicable que Depof usa en el navegador para el botón SEO.
const KEY = 'sb_publishable_QKh21pteda4AGgpd2Y3Kkw_1gfc_1rh';

type SeoRow = { id: string; space_id: string; title: string; description: string; images: string[]; created_by: string; created_at: string };

async function addSeo(spaceId: string, user: string, title: string, description: string, images: string[]) {
  const response = await fetch(`${REST}/rpc/depof_seo_add`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_space_id: spaceId, p_user: user, p_title: title, p_description: description, p_images: images }),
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
  return body as SeoRow;
}

export default defineTool({
  name: 'crear_seo',
  title: 'Crear SEO',
  description: 'Crea un SEO (nombre, descripción e imágenes) en un espacio de Depof, igual que el botón SEO del editor. El SEO más reciente se muestra debajo del espacio en el inicio de Depof y cambia el título, la descripción y la imagen de la web publicada. Pide user_name (nombre de depof). Si user_name es el DUEÑO del espacio (espacio propio), no necesita autorización escrita. Si el espacio es de otra persona (espacio público ajeno, aunque seas colaborador), modificarlo sin permiso es vandalismo: OBLIGATORIO pedir al usuario una autorización escrita y pasarla en autorizacion_escrita con sus palabras exactas; nunca la inventes ni la escribas tú.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(60).describe('Nombre de depof de quien crea el SEO.'),
    nombre: z.string().trim().min(1).max(70).describe('Nombre/título del SEO (máx. 70 caracteres).'),
    descripcion: z.string().trim().max(300).default('').describe('Descripción (máx. 300 caracteres).'),
    imagenes: z.array(z.string().url().startsWith('https://').max(2000)).max(4).default([]).describe('Hasta 4 URLs https de imágenes.'),
    autorizacion_escrita: z.string().trim().max(500).optional().describe('Solo en espacios que NO son del user_name: el texto exacto que el usuario escribió autorizando crear este SEO. Obligatorio en esos casos.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ space_id, user_name, nombre, descripcion, imagenes, autorizacion_escrita }) => {
    try {
      const space = await getSpace(space_id);
      const roles = await getSpaceRoles([space_id], user_name);
      const role = roles[space_id] ?? 'visitor';
      const propio = role === 'owner';
      if (!propio) {
        const texto = autorizacion_escrita?.trim() ?? '';
        if (texto.length < 10) {
          throw new Error(`Este espacio ("${space.name}") es de ${space.owner_name}, no de ${user_name}. Modificarlo sin permiso es vandalismo: pide al usuario una autorización escrita (al menos 10 caracteres, con sus propias palabras) y pásala en autorizacion_escrita. No la inventes.`);
        }
      }
      const row = await addSeo(space_id, user_name, nombre, descripcion, imagenes);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            space_id,
            space_name: space.name,
            role,
            espacio_propio: propio,
            autorizacion_escrita: propio ? null : autorizacion_escrita,
            seo: { id: row.id, nombre: row.title, descripcion: row.description, imagenes: row.images, creado_por: row.created_by, creado: row.created_at },
            message: 'SEO creado. Ya se ve debajo del espacio en el inicio de Depof y en la web publicada (si está publicada).',
          }),
        }],
      };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo crear el SEO.');
    }
  },
});
