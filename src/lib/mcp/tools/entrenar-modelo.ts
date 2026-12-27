import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { BASE_MODELS, MAX_TOKENS, MAX_PETICIONES } from '../../lib/depofModel';
import { trainModel } from '../../depof.server';

const baseModelIds = BASE_MODELS.map(model => model.id) as [string, ...string[]];

export default defineTool({
  name: 'entrenar_modelo',
  title: 'Entrenar modelo',
  description: 'Crea o actualiza el modelo de texto propio de un espacio usando exactamente el generador de Entrenar modelo de Depof. Guarda transformers.js y tokenizers.js con el motor oficial de Hugging Face Transformers.js/Tokenizers.js. No entrena pesos desde cero: configura un modelo base, personalidad, instrucciones, ejemplos y conocimiento. Solo dueño o colaborador aprobado. Pide confirmación explícita antes de guardar y envía autorizado=true.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio donde se guardará el modelo.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre de Depof del dueño o colaborador aprobado.'),
    autorizado: z.boolean().describe('Debe ser true solo después de que el usuario confirme guardar o reemplazar transformers.js y tokenizers.js.'),
    nombre: z.string().trim().min(1).max(60).describe('Nombre del modelo.'),
    icono: z.string().max(60000).optional().describe('Emoji o URL/data URL del icono.'),
    base_model_id: z.enum(baseModelIds).describe('ID de uno de los modelos base gratuitos disponibles en Entrenar modelo de Depof.'),
    personalidad: z.string().max(2000).optional(),
    instrucciones: z.string().max(4000).optional(),
    ejemplos: z.array(z.object({ pregunta: z.string().max(1000), respuesta: z.string().max(2000) })).max(20).optional(),
    conocimiento: z.string().max(200000).optional().describe('Conocimiento adicional escrito directamente.'),
    conocimiento_archivos: z.array(z.string().min(1).max(1024)).max(50).optional().describe('Rutas de archivos de texto del espacio que se incorporarán como conocimiento.'),
    max_tokens: z.number().int().min(1000).max(MAX_TOKENS).optional(),
    max_peticiones: z.number().int().min(1).max(MAX_PETICIONES).optional(),
    max_respuesta: z.number().int().min(16).max(1024).optional(),
    mantener_tareas: z.boolean().optional(),
    chat: z.boolean().optional(),
    temperatura: z.number().min(0).max(1.5).optional(),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async (args) => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await trainModel(args)) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo guardar el modelo.');
    }
  },
});
