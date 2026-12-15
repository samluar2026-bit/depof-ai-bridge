import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { listSpaces } from '../../depof.server';
export default defineTool({ name: 'list_spaces', title: 'Listar espacios públicos', description: 'Lista hasta 50 espacios públicos reales de depof; usa offset para la siguiente página.', inputSchema: { offset: z.number().int().min(0).max(100000).default(0).describe('Número de espacios que saltar.') }, annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true }, handler: async ({ offset }) => {
  try { const spaces = await listSpaces(offset); return { content: [{ type: 'text', text: JSON.stringify({ spaces, next_offset: spaces.length === 50 ? offset + 50 : null }) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudieron leer los espacios.'); }
} });
