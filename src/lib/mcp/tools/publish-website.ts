import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { publishWebsite } from '../../publish.server';

export default defineTool({
  name: 'publish_website',
  title: 'Publicar una web de Depof',
  description: 'Publica un espacio de Depof usando el mismo sistema que el botón «Publicar»: asigna el dominio en spaces.domain y devuelve la URL pública /p/{dominio}. No despliega en Vercel ni copia archivos a otro servicio. Usa compile_space antes si acabas de editar el sitio y publica solo cuando el usuario lo haya pedido.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio que se va a publicar.'),
    domain: z.string().trim().min(1).max(255).describe('Nombre para la URL pública, por ejemplo mi-web o mi-web.com. Depof lo normaliza igual que su formulario de publicación.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async ({ space_id, domain }) => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await publishWebsite(space_id, domain)) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo publicar la web.');
    }
  },
});
