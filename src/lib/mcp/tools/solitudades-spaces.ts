import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { sendMemberRequest, memberRequestStatus } from '../../depof.server';

export default defineTool({
  name: 'solitudades_spaces',
  title: 'Enviar solicitud de colaborador',
  description: 'Envía una solicitud para colaborar en un espacio público de depof que no es tuyo, igual que el botón «Unir» de la web. El dueño la verá como pendiente y podrá aceptarla o rechazarla. action=enviar manda la solicitud con el nombre de depof del usuario (user_name); action=estado consulta si sigue pendiente, fue aceptada o no existe. Pregunta al usuario su nombre de depof y confirma antes de enviar.',
  inputSchema: {
    action: z.enum(['enviar', 'estado']).optional().describe('enviar (por defecto) o estado.'),
    space_id: z.uuid().describe('UUID del espacio público, devuelto por list_spaces.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre de depof de quien quiere colaborar.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async ({ action, space_id, user_name }) => {
    try {
      const result = action === 'estado' ? await memberRequestStatus(space_id, user_name) : await sendMemberRequest(space_id, user_name);
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo enviar la solicitud.'); }
  },
});
