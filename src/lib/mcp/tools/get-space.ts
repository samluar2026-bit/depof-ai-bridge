import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace } from '../../depof.server';
export default defineTool({ name: 'get_space', title: 'Consultar un espacio', description: 'Consulta los datos públicos de un espacio real de depof por su UUID.', inputSchema: { space_id: z.uuid().describe('UUID devuelto por list_spaces.') }, annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true }, handler: async ({ space_id }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify(await getSpace(space_id)) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'Espacio no disponible.'); }
} });
