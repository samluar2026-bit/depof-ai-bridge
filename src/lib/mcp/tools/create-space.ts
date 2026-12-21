import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { createSpace } from '../../depof.server';
export default defineTool({ name: 'create_space', title: 'Crear un espacio', description: 'Crea un espacio nuevo en depof con el nombre indicado con index.html, readme.md (guías de webs) y la carpeta save para guardar archivos de webs, igual que el botón «Crear espacio». owner_name es el nombre de depof del usuario: con ese nombre será el dueño en la web. Pregunta al usuario su nombre de depof si no lo sabes.', inputSchema: { name: z.string().min(1).max(100).describe('Nombre del espacio.'), owner_name: z.string().min(1).max(100).describe('Nombre de depof del dueño (el que usa para entrar en depof).') }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, handler: async ({ name, owner_name }) => {
  try { return { content: [{ type: 'text', text: JSON.stringify(await createSpace(name, owner_name)) }] }; } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo crear el espacio.'); }
} });
