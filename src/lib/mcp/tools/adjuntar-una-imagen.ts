import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { attachImageAsset } from '../../depof.server';

export default defineTool({
  name: 'adjuntar_una_imagen',
  title: 'Adjuntar una imagen',
  description: 'Sube una imagen al espacio activo de Depof y la guarda en public/assets/. Acepta PNG, JPG, WebP, GIF, AVIF y SVG de hasta 5 MB. Devuelve la ruta y fragmentos HTML/JSX listos para insertar. Para colocarla en una sección concreta, lee el archivo de destino y luego usa edit_file para insertar el fragmento donde pidió el usuario. Solo el dueño o un colaborador aprobado puede subir imágenes.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof donde se guardará la imagen.'),
    user_name: z.string().min(1).max(80).describe('Nombre de Depof del dueño o colaborador aprobado.'),
    file_name: z.string().min(1).max(255).describe('Nombre original del archivo, por ejemplo logo.svg o foto.png.'),
    mime_type: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml']).describe('Tipo MIME real de la imagen.'),
    image_base64: z.string().min(4).max(7000000).describe('Contenido binario de la imagen codificado en base64, sin el prefijo data:.'),
    alt_text: z.string().max(300).default('Imagen').describe('Texto alternativo accesible para la imagen.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  handler: async ({ space_id, user_name, file_name, mime_type, image_base64, alt_text }) => {
    try {
      const result = await attachImageAsset(space_id, user_name, file_name, mime_type, image_base64, alt_text);
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo adjuntar la imagen.');
    }
  },
});
