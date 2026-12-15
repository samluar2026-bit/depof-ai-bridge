import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { listFiles } from '../../depof.server';
export default defineTool({ name: 'list_files', title: 'Listar archivos y carpetas', description: 'Lista hasta 100 rutas públicas de un espacio de depof, sin descargar su contenido.', inputSchema: { space_id: z.uuid().describe('UUID del espacio público.'), offset: z.number().int().min(0).max(100000).default(0).describe('Número de rutas que saltar.') }, annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true }, handler: async ({ space_id, offset }) => {
  try { const files = await listFiles(space_id, offset); return { content: [{ type: 'text', text: JSON.stringify({ files, next_offset: files.length === 100 ? offset + 100 : null }) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudieron leer los archivos.'); }
} });
