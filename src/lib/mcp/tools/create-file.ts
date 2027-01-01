import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { pathSchema } from '../../depof-schema';
import { createFile } from '../../depof.server';
export default defineTool({ name: 'create_file', title: 'Crear un archivo', description: 'Crea un archivo nuevo en un espacio público de depof y guarda automáticamente los cambios. Crea las carpetas que falten. No sobrescribe: si la ruta ya existe, usa edit_file. Máximo 15 GB por archivo guardado en Depof (los archivos en Supabase Storage del plan Free: máximo 50 MB).', inputSchema: { space_id: z.uuid().describe('UUID del espacio público.'), path: pathSchema.describe('Ruta relativa nueva, por ejemplo index.html o css/estilos.css.'), content: z.string().default('').describe('Contenido inicial del archivo.') }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, handler: async ({ space_id, path, content }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify(await createFile(space_id, path, content)) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo crear el archivo.'); }
} });
