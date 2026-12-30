import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { pathSchema } from '../../depof-schema';
import { duplicateFile } from '../../depof.server';

export default defineTool({
  name: 'duplicar_archivo',
  title: 'Duplicar un archivo',
  description: 'Crea una copia independiente de un archivo en el mismo espacio y carpeta, con el sufijo (copia N). No modifica el original ni copia su historial. Solo archivos, máximo 15 GB. Para espacios públicos o de otras personas, pide autorización explícita al usuario antes de llamar esta herramienta. La confirmación no verifica identidad ni sustituye los permisos reales de Depof: el servidor MCP público no puede demostrar quién es dueño del espacio.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    path: pathSchema.describe('Ruta relativa exacta del archivo original.'),
    confirm_path: z.string().max(1024).describe('Debe ser idéntica a path como confirmación de la ruta que se va a duplicar.'),
    authorized: z.literal(true).describe('Debe ser true solo después de que el usuario autorice explícitamente la duplicación.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ space_id, path, confirm_path, authorized }) => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await duplicateFile(space_id, path, confirm_path, authorized)) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo duplicar el archivo.');
    }
  },
});
