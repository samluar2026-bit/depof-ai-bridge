import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';

const INDEXEA_URL = 'https://depof.lovable.app/api/public/indexea';

export default defineTool({
  name: 'indexea_una_web',
  title: 'Indexea una web',
  description: 'Solicita la indexación de una web publicada de Depof o consulta su estado usando el Indexea existente de Depof. Requiere space_id y user_name (nombre de Depof). Solo el dueño o un colaborador aprobado puede usarlo; el endpoint oficial de Depof valida ese permiso. La web debe estar publicada. Google decide cuándo indexarla y no se garantiza la indexación.',
  inputSchema: {
    action: z.enum(['request', 'status']).describe('request: solicitar indexación. status: consultar el estado actual.'),
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre exacto de la cuenta de Depof: dueño o colaborador aprobado.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, space_id, user_name }) => {
    try {
      const response = await fetch(INDEXEA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, space_id, user_name }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await response.json().catch(() => ({})) as {
        error?: unknown;
        published?: boolean;
        url?: string | null;
        request?: { id?: string; status?: string; requested_by?: string; note?: string; created_at?: string } | null;
        already?: boolean;
      };
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : `Indexea respondió con HTTP ${response.status}.`);
      return { content: [{ type: 'text', text: JSON.stringify({
        accion: action,
        publicado: data.published ?? false,
        url: data.url ?? null,
        solicitud: data.request ?? null,
        solicitud_duplicada: data.already ?? false,
        nota: 'La solicitud se gestiona mediante el Indexea existente de Depof. Google puede tardar y no se garantiza que indexe la web.',
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo conectar con Indexea de Depof.');
    }
  },
});
