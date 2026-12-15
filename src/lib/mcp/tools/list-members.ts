import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { listMembers } from '../../depof.server';
export default defineTool({ name: 'list_members', title: 'Ver colaboradores y solicitudes', description: 'Lista los colaboradores de un espacio de depof: las solicitudes pendientes (status pending) y los ya aceptados (status approved).', inputSchema: { space_id: z.uuid().describe('UUID del espacio público.'), status: z.enum(['pending', 'approved', 'all']).default('pending').describe('Filtra por estado: pending (solicitudes), approved (colaboradores) o all.') }, annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true }, handler: async ({ space_id, status }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify({ members: await listMembers(space_id, status) }) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudieron leer los colaboradores.'); }
} });
