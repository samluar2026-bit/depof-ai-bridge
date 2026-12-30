import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { pathSchema } from '../../depof-schema';
import { editFile } from '../../depof.server';
export default defineTool({ name: 'edit_file', title: 'Editar un archivo', description: 'Reemplaza todo el contenido de un archivo existente de un espacio público de depof. Guarda la versión anterior en el historial. Máximo 15 GB por archivo guardado en Depof (los archivos en Supabase Storage del plan Free: máximo 50 MB). Lee el archivo con read_file antes de editarlo.', inputSchema: { space_id: z.uuid().describe('UUID del espacio público.'), path: pathSchema.describe('Ruta relativa exacta de un archivo existente.'), content: z.string().describe('Contenido completo nuevo del archivo.') }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }, handler: async ({ space_id, path, content }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify(await editFile(space_id, path, content)) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo editar el archivo.'); }
} });
