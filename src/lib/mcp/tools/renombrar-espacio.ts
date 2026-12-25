import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles, renameSpace } from '../../depof.server';

export default defineTool({
  name: 'renombrar_espacio',
  title: 'Renombrar un espacio',
  description: 'Cambia el NOMBRE de un espacio de Depof, igual que el botón Renombrar del inicio (máx. 80 caracteres). No cambia archivos ni el dominio publicado /p/{dominio}. Pide user_name (nombre de depof). Si user_name es el DUEÑO (espacio propio): confirma el nombre nuevo con el usuario y envía autorizado=true. Si el espacio es de otra persona (espacio público ajeno, aunque seas colaborador): OBLIGATORIO pedir una autorización escrita al usuario y pasarla en autorizacion_escrita con sus palabras exactas; nunca la inventes ni la escribas tú.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(60).describe('Nombre de depof de quien pide el cambio.'),
    nuevo_nombre: z.string().trim().min(1).max(80).describe('Nuevo nombre del espacio (máx. 80 caracteres).'),
    autorizado: z.boolean().describe('true solo después de que el usuario confirme el cambio de nombre.'),
    autorizacion_escrita: z.string().trim().max(500).optional().describe('Solo en espacios que NO son del user_name: el texto exacto que el usuario escribió autorizando renombrarlo. Obligatorio en esos casos.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async ({ space_id, user_name, nuevo_nombre, autorizado, autorizacion_escrita }) => {
    try {
      const space = await getSpace(space_id);
      if (!autorizado) throw new Error(`Antes de renombrar "${space.name}" a "${nuevo_nombre}" pide confirmación al usuario y vuelve a llamar con autorizado=true.`);
      const role = (await getSpaceRoles([space_id], user_name))[space_id] ?? 'visitor';
      const propio = role === 'owner';
      if (!propio && (autorizacion_escrita?.trim().length ?? 0) < 10) {
        throw new Error(`Este espacio ("${space.name}") es de ${space.owner_name}, no de ${user_name}. Renombrarlo sin permiso es vandalismo: pide al usuario una autorización escrita (al menos 10 caracteres, con sus propias palabras) y pásala en autorizacion_escrita. No la inventes.`);
      }
      const result = await renameSpace(space_id, nuevo_nombre);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            space_id,
            antes: result.before,
            ahora: result.space.name,
            cambiado: result.changed,
            dueño: result.space.owner_name,
            role,
            espacio_propio: propio,
            autorizacion_escrita: propio ? null : autorizacion_escrita,
            url: `https://depof.lovable.app/space/${space_id}`,
            message: result.changed ? 'Espacio renombrado. El nombre nuevo ya se ve en el inicio de Depof y dentro del espacio.' : 'El espacio ya tenía ese nombre; no hubo cambios.',
          }),
        }],
      };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo renombrar el espacio.');
    }
  },
});
