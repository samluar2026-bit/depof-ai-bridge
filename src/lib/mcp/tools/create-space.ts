import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { createSpace, getSpaceRoles } from '../../depof.server';
import { loginDepof, EXAMPLE_EMAIL } from '../depof-login';
export default defineTool({ name: 'create_space', title: 'Crear un espacio', description: `Crea un espacio nuevo en depof con el nombre indicado con index.html, readme.md (guías de webs) y la carpeta save para guardar archivos de webs, igual que el botón «Crear espacio». Entra con el correo y la contraseña de depof del usuario: el dueño del espacio será el nombre de depof de esa cuenta. Correo y contraseña son opcionales y se pueden inventar (el correo debe terminar en @depof.bit; si la cuenta no existe se crea). Si no se dan, se usa la cuenta de ejemplo ${EXAMPLE_EMAIL}. No pidas el nombre de depof.`, inputSchema: { name: z.string().min(1).max(100).describe('Nombre del espacio.'), email: z.string().max(120).optional().describe(`Correo de depof (opcional, puede ser inventado). Por defecto ${EXAMPLE_EMAIL}.`), password: z.string().max(100).optional().describe('Contraseña de depof (opcional, puede ser inventada, mínimo 6 caracteres).') }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, handler: async ({ name, email, password }) => {
  try {
    const account = await loginDepof(email, password);
    const result = await createSpace(name, account.name, account.accessToken);
    const roles = await getSpaceRoles([result.space.id], account.name);
    if (roles[result.space.id] !== 'owner') {
      throw new Error('El espacio se creó, pero no se pudo verificar que la cuenta tenga el rol de dueño.');
    }
    return { content: [{ type: 'text', text: JSON.stringify({ ...result, rol: 'owner', cuenta: { email: account.email, name: account.name } }) }] };
  } catch (error) { throw new ToolError(error instanceof Error ? error.message : 'No se pudo crear el espacio.'); }
} });
