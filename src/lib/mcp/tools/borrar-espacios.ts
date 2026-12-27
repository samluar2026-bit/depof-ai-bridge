import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { deleteOwnedSpace } from '../../depof.server';

export default defineTool({
  name: 'borrar_espacios',
  title: 'Borrar espacios suyos',
  description: 'Elimina un espacio de Depof que pertenezca al usuario indicado. Solo permite borrar espacios propios: compara user_name con owner_name y rechaza espacios ajenos, incluso si el usuario es colaborador. Es irreversible y elimina los archivos y solicitudes/colaboradores asociados. Pide confirmación explícita antes de llamar y envía autorizado=true. Nunca lo uses para borrar espacios de otras personas.',
  inputSchema: {
    space_id: z.uuid().describe('UUID exacto del espacio propio que se va a borrar.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre exacto con el que el usuario entra a Depof; debe coincidir con el dueño del espacio.'),
    autorizado: z.boolean().describe('Debe ser true únicamente después de que el usuario confirme explícitamente que quiere borrar este espacio y sus datos asociados.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  handler: async ({ space_id, user_name, autorizado }) => {
    try {
      if (!autorizado) throw new Error('El borrado es irreversible. Muestra el nombre del espacio y pide confirmación explícita; después vuelve a llamar con autorizado=true.');
      return { content: [{ type: 'text', text: JSON.stringify(await deleteOwnedSpace(space_id, user_name)) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo borrar el espacio.');
    }
  },
});
