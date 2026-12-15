import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { loadSpaceSources } from '../../depof.server';
import { compileFiles } from '../../compile.server';
export default defineTool({ name: 'compile_space', title: 'Compilar y buscar errores', description: 'Revisa la sintaxis de los archivos HTML, CSS, JavaScript, TypeScript, JSX y TSX de un espacio de depof (como el botón «Compilación») y devuelve la lista de errores con archivo y línea. Úsalo después de editar para comprobar que no rompiste nada.', inputSchema: { space_id: z.uuid().describe('UUID del espacio público.') }, annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true }, handler: async ({ space_id }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify(compileFiles(await loadSpaceSources(space_id))) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo compilar el espacio.'); }
} });
