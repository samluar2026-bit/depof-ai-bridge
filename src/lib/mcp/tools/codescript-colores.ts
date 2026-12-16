import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { pathSchema } from '../../depof-schema';
import { readFileWithVersions } from '../../depof.server';
import { compileFiles } from '../../compile.server';
import { renderColors, errorsForFile } from '../../code-colors';

const COMPILABLE = /\.(js|jsx|ts|tsx|css|html)$/i;

export default defineTool({
  name: 'codescript_colores',
  title: 'Ver código con colores (como GitHub)',
  description: 'Muestra el código de un archivo de depof con colores como en GitHub: el código con resaltado de sintaxis, 🔴 rojo para errores de compilación (con su línea) y líneas quitadas, 🟢 verde para líneas añadidas o archivo sin errores, y 🔵 azul para información y bloques de cambios. Compara con una versión anterior del historial (por defecto la última). Muestra el resultado al usuario tal cual, en Markdown.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de depof.'),
    path: pathSchema.describe('Ruta relativa exacta del archivo.'),
    compare_with: z.number().int().min(1).max(50).default(1).describe('Con qué versión anterior comparar: 1 = la más reciente del historial, 2 = la de antes, etc.'),
    show_code: z.boolean().default(true).describe('Incluir el código completo con resaltado de sintaxis.'),
    offset: z.number().int().min(0).default(0).describe('Carácter desde el que mostrar el código en archivos grandes.'),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  handler: async ({ space_id, path, compare_with, show_code, offset }) => {
    try {
      const { content, versions } = await readFileWithVersions(space_id, path);
      const previous = versions.length >= compare_with ? versions[versions.length - compare_with].content : null;
      const errors = COMPILABLE.test(path) ? errorsForFile(path, compileFiles([{ path, content }]).errors) : null;
      const { markdown, summary } = renderColors({ path, content, previous, versions: versions.length, errors, showCode: show_code, offset });
      return { content: [{ type: 'text', text: markdown }, { type: 'text', text: JSON.stringify(summary) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo mostrar el código.');
    }
  },
});
