import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { attachAudioAsset } from '../../depof.server';

export default defineTool({
  name: 'adjuntar_audio',
  title: 'Adjuntar audio',
  description: 'Adjunta un archivo MP3, WAV, OGG o M4A al espacio de Depof indicado y lo guarda en public/assets/, siguiendo el mismo flujo del botón Adjuntar audio del editor. Devuelve la ruta, el tamaño y fragmentos HTML/JSX con un reproductor de audio. Solo el dueño del espacio o un colaborador aprobado puede subir audios. Envía audio_base64 sin el prefijo data:.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof donde se guardará el audio.'),
    user_name: z.string().min(1).max(80).describe('Nombre de Depof del dueño o colaborador aprobado.'),
    file_name: z.string().min(1).max(255).describe('Nombre original del archivo, por ejemplo musica.mp3 o voz.m4a.'),
    mime_type: z.enum(['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4']).describe('Tipo MIME del archivo: MP3 audio/mpeg, WAV audio/wav, OGG audio/ogg o M4A audio/mp4.'),
    audio_base64: z.string().min(4).max(70000000).describe('Contenido binario del audio codificado en base64, sin el prefijo data:.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  handler: async ({ space_id, user_name, file_name, mime_type, audio_base64 }) => {
    try {
      const result = await attachAudioAsset(space_id, user_name, file_name, mime_type, audio_base64);
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo adjuntar el audio.');
    }
  },
});
