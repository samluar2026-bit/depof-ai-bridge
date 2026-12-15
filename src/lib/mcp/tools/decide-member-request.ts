import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { decideMemberRequest } from '../../depof.server';
export default defineTool({ name: 'decide_member_request', title: 'Aceptar o rechazar una solicitud', description: 'Acepta o rechaza una solicitud pendiente de colaborador en un espacio de depof, igual que el dueño en la web. Aceptar le permite editar el espacio; rechazar borra la solicitud. Confirma con el usuario antes de decidir.', inputSchema: { space_id: z.uuid().describe('UUID del espacio público.'), user_name: z.string().min(1).max(200).describe('Nombre exacto del solicitante, devuelto por list_members.'), decision: z.enum(['accept', 'reject']).describe('accept para aceptar, reject para rechazar.') }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }, handler: async ({ space_id, user_name, decision }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify(await decideMemberRequest(space_id, user_name, decision)) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo procesar la solicitud.'); }
} });
