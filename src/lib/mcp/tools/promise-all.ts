import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';

// promise_all: ejecuta varias herramientas de este MCP a la vez, como Promise.all / Promise.allSettled.
// No salta ninguna regla: cada llamada se valida con el esquema de su herramienta y su propio
// handler sigue pidiendo user_name, autorizado=true, confirm_path o autorizacion_escrita cuando corresponde.
type AnyTool = {
  name: string;
  inputSchema?: Record<string, z.ZodType>;
  strict?: boolean;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
  handler: (args: any, ctx: any) => unknown;
};

const MAX_CALLS = 10;
const DEFAULT_TIMEOUT_MS = 50_000;

function errorText(e: unknown) {
  if (e instanceof z.ZodError) return 'Argumentos no válidos: ' + e.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`).join('; ');
  return e instanceof Error ? e.message : String(e);
}

function withTimeout<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${name} tardó más de ${Math.round(ms / 1000)} s.`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export function createPromiseAll(tools: readonly AnyTool[]) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  return defineTool({
    name: 'promise_all',
    title: 'Promesas con promise_all',
    description: `Ejecuta en paralelo varias herramientas de este MCP de depof en una sola llamada (como Promise.all), hasta ${MAX_CALLS} a la vez. Útil para leer muchos archivos, consultar varios espacios o compilar y probar a la vez. Cada llamada es { herramienta, argumentos } con el nombre y los argumentos exactos de esa herramienta; se validan igual que si la llamaras sola y conservan todas sus reglas (user_name, autorizado=true, confirm_path, autorizacion_escrita): nunca las inventes. modo=all_settled (por defecto) devuelve el resultado o el error de cada una en el mismo orden; modo=all se detiene y falla en cuanto una falle (los cambios de las que ya terminaron no se deshacen). No pongas en paralelo dos cambios sobre el mismo archivo ni cambios que dependan del resultado de otro: hazlos uno tras otro. No admite promise_all dentro de promise_all.`,
    inputSchema: {
      llamadas: z.array(z.object({
        herramienta: z.string().trim().min(1).max(80).describe('Nombre exacto de la herramienta, p. ej. read_file.'),
        argumentos: z.record(z.string(), z.unknown()).optional().describe('Argumentos de esa herramienta.'),
      })).min(1).max(MAX_CALLS).describe('Herramientas a ejecutar a la vez.'),
      modo: z.enum(['all_settled', 'all']).optional().describe('all_settled (por defecto): devuelve todo, aunque alguna falle. all: falla en cuanto una falle.'),
      timeout_segundos: z.number().int().min(5).max(55).optional().describe('Límite por llamada (por defecto 50 s).'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    handler: async ({ llamadas, modo, timeout_segundos }, ctx) => {
      const ms = (timeout_segundos ?? DEFAULT_TIMEOUT_MS / 1000) * 1000;
      const prepared = llamadas.map((c, i) => {
        if (c.herramienta === 'promise_all') throw new ToolError(`Llamada ${i + 1}: promise_all no puede llamarse a sí misma.`);
        const tool = byName.get(c.herramienta);
        if (!tool) throw new ToolError(`Llamada ${i + 1}: no existe la herramienta "${c.herramienta}".`);
        return { i, tool, args: c.argumentos ?? {} };
      });

      const run = async ({ tool, args }: (typeof prepared)[number]) => {
        const shape = tool.inputSchema ?? {};
        const schema = tool.strict === false ? z.object(shape) : z.strictObject(shape);
        const parsed = schema.parse(args);
        return withTimeout(Promise.resolve(tool.handler(parsed, ctx)), ms, tool.name);
      };

      const started = Date.now();
      if (modo === 'all') {
        try {
          const results = await Promise.all(prepared.map(run));
          return { content: [{ type: 'text', text: JSON.stringify({ modo: 'all', total: results.length, ms: Date.now() - started, resultados: results.map((r, i) => ({ n: i + 1, herramienta: prepared[i]!.tool.name, ok: true, resultado: r })) }) }] };
        } catch (e) {
          throw new ToolError('promise_all (all) se detuvo: ' + errorText(e));
        }
      }
      const settled = await Promise.allSettled(prepared.map(run));
      const resultados = settled.map((s, i) => s.status === 'fulfilled'
        ? { n: i + 1, herramienta: prepared[i]!.tool.name, ok: true, resultado: s.value }
        : { n: i + 1, herramienta: prepared[i]!.tool.name, ok: false, error: errorText(s.reason) });
      const ok = resultados.filter((r) => r.ok).length;
      return { content: [{ type: 'text', text: JSON.stringify({ modo: 'all_settled', total: resultados.length, correctas: ok, fallidas: resultados.length - ok, ms: Date.now() - started, resultados }) }] };
    },
  });
}
