import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { pathSchema } from '../../depof-schema';
import { deleteFile } from '../../depof.server';
export default defineTool({ name: 'delete_file', title: 'Borrar un archivo', description: 'Borra un archivo (no carpetas) de un espacio público de depof. Es irreversible. Pide confirmación al usuario y repite la ruta exacta en confirm_path.', inputSchema: { space_id: z.uuid().describe('UUID del espacio público.'), path: pathSchema.describe('Ruta relativa exacta del archivo.'), confirm_path: z.string().max(1024).describe('Debe ser idéntica a path para confirmar el borrado.') }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }, handler: async ({ space_id, path, confirm_path }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify(await deleteFile(space_id, path, confirm_path)) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo borrar el archivo.'); }
} });
