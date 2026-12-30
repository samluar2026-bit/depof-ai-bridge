import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';

// etc_depof: una sola puerta a TODAS las funciones de este MCP de depof.
// Primero action=listar (o buscar), luego action=usar con { funcion, argumentos }.
// No salta ninguna regla: los argumentos se validan con el esquema de cada función y su handler
// sigue pidiendo user_name, autorizado=true, confirm_path o autorizacion_escrita cuando corresponde.
type AnyTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, z.ZodType>;
  strict?: boolean;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
  handler: (args: any, ctx: any) => unknown;
};

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v) }] });

function describeArgs(shape: Record<string, z.ZodType> = {}) {
  return Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, { opcional: s.isOptional(), descripcion: s.description ?? '' }]));
}

export function createEtcDepof(tools: readonly AnyTool[]) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  return defineTool({
    name: 'etc_depof',
    title: 'Todas las funciones de depof',
    description: 'etc_depof es la forma fácil de usar CUALQUIER función de depof desde un solo sitio: espacios, archivos, compartir, plantillas, publicar, colaboradores, base de datos, diseño, SEO, imágenes, GitHub, Edge y todo lo demás de este MCP. action=listar devuelve todas las funciones con su nombre y para qué sirven; action=buscar con texto filtra (p. ej. "compartir", "publicar"); action=ver con funcion muestra sus argumentos; action=usar con funcion y argumentos la ejecuta y devuelve su resultado real. Cada función conserva sus reglas (user_name, autorizado=true, confirm_path, autorizacion_escrita): nunca las inventes y confirma con el usuario antes de borrar, publicar o cambiar algo.',
    inputSchema: {
      action: z.enum(['listar', 'buscar', 'ver', 'usar']).describe('listar, buscar, ver o usar.'),
      texto: z.string().max(120).optional().describe('buscar: palabras a buscar en el nombre y la descripción.'),
      funcion: z.string().max(80).optional().describe('ver/usar: nombre exacto de la función, p. ej. list_spaces.'),
      argumentos: z.record(z.string(), z.unknown()).optional().describe('usar: argumentos de esa función.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    handler: async ({ action, texto, funcion, argumentos }, ctx) => {
      const resumen = (t: AnyTool) => ({ funcion: t.name, nombre: t.title ?? t.name, para_que: (t.description ?? '').slice(0, 220), solo_lectura: t.annotations?.readOnlyHint === true });
      if (action === 'listar') return text({ total: tools.length, funciones: tools.map(resumen) });
      if (action === 'buscar') {
        const q = (texto ?? '').toLowerCase().split(/\s+/).filter(Boolean);
        const found = tools.filter((t) => q.every((w) => `${t.name} ${t.title ?? ''} ${t.description ?? ''}`.toLowerCase().includes(w)));
        return text({ total: found.length, funciones: found.map(resumen) });
      }
      const tool = funcion ? byName.get(funcion) : undefined;
      if (!tool) throw new ToolError(`No existe la función "${funcion ?? ''}". Usa action=listar.`);
      if (action === 'ver') return text({ ...resumen(tool), descripcion: tool.description, argumentos: describeArgs(tool.inputSchema) });
      const schema = tool.strict === false ? z.object(tool.inputSchema ?? {}) : z.strictObject(tool.inputSchema ?? {});
      const parsed = schema.safeParse(argumentos ?? {});
      if (!parsed.success) throw new ToolError('Argumentos no válidos: ' + parsed.error.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`).join('; '));
      return await Promise.resolve(tool.handler(parsed.data, ctx)) as never;
    },
  });
}
