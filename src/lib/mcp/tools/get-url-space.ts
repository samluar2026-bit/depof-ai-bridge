import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace } from '../../depof.server';

export default defineTool({
  name: 'get_url_space',
  title: 'Obtener URL de un espacio',
  description: 'Obtiene el enlace directo del espacio de Depof por su UUID. Devuelve siempre https://depof.lovable.app/space/{id}, no el enlace del editor ni una ruta de dominio. Usa list_spaces para encontrar el UUID.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio devuelto por list_spaces.'),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  handler: async ({ space_id }) => {
    try {
      const space = await getSpace(space_id);
      const url = `https://depof.lovable.app/space/${space.id}`;
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            space_id: space.id,
            name: space.name,
            published: Boolean(space.domain),
            domain: space.domain,
            url,
          }),
        }],
      };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo obtener la URL del espacio.');
    }
  },
});
