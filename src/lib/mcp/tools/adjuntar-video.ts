import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { attachVideoAsset } from '../../depof.server';

export default defineTool({
  name: 'adjuntar_video',
  title: 'Adjuntar vídeo',
  description: 'Adjunta un vídeo MP4, WebM, OGV u MOV de hasta 50 MB al espacio de Depof indicado y lo guarda en public/assets/. Devuelve la ruta, el tamaño y fragmentos HTML/JSX con un reproductor de vídeo. Solo el dueño del espacio o un colaborador aprobado puede subir vídeos. Envía video_base64 sin el prefijo data:.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof donde se guardará el vídeo.'),
    user_name: z.string().min(1).max(80).describe('Nombre de Depof del dueño o colaborador aprobado.'),
    file_name: z.string().min(1).max(255).describe('Nombre original del archivo, por ejemplo clip.mp4 o demo.webm.'),
    mime_type: z.enum(['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime']).describe('Tipo MIME real: MP4 video/mp4, WebM video/webm, OGV video/ogg o MOV video/quicktime.'),
    video_base64: z.string().min(4).max(70000000).describe('Contenido binario del vídeo codificado en base64, sin el prefijo data:.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  handler: async ({ space_id, user_name, file_name, mime_type, video_base64 }) => {
    try {
      const result = await attachVideoAsset(space_id, user_name, file_name, mime_type, video_base64);
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo adjuntar el vídeo.');
    }
  },
});
