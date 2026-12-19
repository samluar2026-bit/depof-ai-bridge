import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace } from '../../depof.server';

export default defineTool({
  name: 'abrir_cargador_de_imagen',
  title: 'Abrir cargador de imagen',
  description: 'Genera un enlace para que el usuario suba una imagen desde su navegador cuando el cliente IA no puede enviar el archivo o base64. Es temporal, público e INSEGURO: no verifica dueño ni colaborador; cualquiera que tenga el enlace puede subir imágenes al espacio indicado. Advierte al usuario antes de compartir el enlace. Después de que confirme la subida, usa list_files y read_file y edita el archivo destino según su petición.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio público de Depof destino.'),
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async ({ space_id }) => {
    try {
      const space = await getSpace(space_id);
      const url = `https://depofmcp.lovable.app/upload-image?space_id=${encodeURIComponent(space_id)}`;
      return { content: [{ type: 'text', text: JSON.stringify({ space_id, space_name: space.name, upload_url: url, security_warning: 'Carga temporal pública e insegura: no verifica dueño ni colaborador. Cualquiera con este enlace puede subir imágenes a este espacio. Compártelo solo si aceptas ese riesgo.', instructions: 'Abre el enlace, selecciona una imagen y pulsa Subir. Cuando termine, confirma al asistente; después podrá usar list_files y read_file para insertar la imagen en el archivo que indiques.' }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo preparar el cargador.');
    }
  },
});
