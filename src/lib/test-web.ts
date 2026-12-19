// test_web: real browser actions on a depof space, replayed on a real page.
import { z } from 'zod';

export const MAX_ACTIONS_PER_CALL = 10;
export const MAX_SESSION_ACTIONS = 30;
export const MAX_WAIT_MS = 15000;

export const actionSchema = z.object({
  tipo: z.enum(['click', 'escribir', 'tecla', 'esperar', 'scroll', 'hover', 'seleccionar', 'navegar', 'js'])
    .describe('click: pulsa un elemento. escribir: teclea texto en un campo. tecla: pulsa una tecla o combinación (Space, Enter, Tab, Escape, ArrowUp, a, Control+a…). esperar: espera ms. scroll: desplaza la página. hover: pasa el ratón. seleccionar: elige una opción de un <select>. navegar: cambia de ruta (#hash o /ruta). js: ejecuta JavaScript en la página y devuelve su valor.'),
  objetivo: z.string().max(300).optional().describe('Elemento: selector CSS (#id, .clase, button[type=submit]) o el texto visible / etiqueta / placeholder del elemento. Para tecla es opcional (por defecto el elemento enfocado).'),
  texto: z.string().max(2000).optional().describe('escribir: texto a teclear. tecla: la tecla. seleccionar: valor o texto de la opción. navegar: la ruta. js: el código (puede usar await y return).'),
  ms: z.number().int().min(0).max(MAX_WAIT_MS).optional().describe('esperar: milisegundos (máx. 15000). scroll: píxeles hacia abajo (negativo = arriba).'),
  enter: z.boolean().optional().describe('escribir: pulsa Enter al terminar.'),
  limpiar: z.boolean().optional().describe('escribir: borra el contenido del campo antes (por defecto true).'),
});
export type TestWebAction = z.infer<typeof actionSchema>;

export interface TestWebSession { v: 2; space_id: string; actions: TestWebAction[] }

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(token: string): string {
  const bin = atob(token.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
}

export const encodeSession = (s: TestWebSession) => toBase64Url(JSON.stringify(s));

/** A session token only carries the action history; permissions are checked on every call. */
export function decodeSession(token: string): TestWebSession | null {
  try {
    const parsed = z.object({ v: z.literal(2), space_id: z.uuid(), actions: z.array(actionSchema).max(MAX_SESSION_ACTIONS) }).safeParse(JSON.parse(fromBase64Url(token)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function describeAction(a: TestWebAction): string {
  const t = a.objetivo ? ` ${a.objetivo}` : '';
  if (a.tipo === 'escribir') return `escribir${t} ← "${a.texto ?? ''}"${a.enter ? ' + Enter' : ''}`;
  if (a.tipo === 'tecla') return `tecla ${a.texto ?? ''}${t}`;
  if (a.tipo === 'esperar') return `esperar ${a.ms ?? 0} ms`;
  if (a.tipo === 'scroll') return `scroll ${a.ms ?? 600}${t}`;
  if (a.tipo === 'seleccionar') return `seleccionar${t} = ${a.texto ?? ''}`;
  if (a.tipo === 'navegar') return `navegar ${a.texto ?? ''}`;
  if (a.tipo === 'js') return 'js';
  return `${a.tipo}${t}`;
}

/** Validates one action's required fields. Returns an error message or null. */
export function actionProblem(a: TestWebAction): string | null {
  if (['click', 'hover', 'seleccionar', 'escribir'].includes(a.tipo) && !a.objetivo) return `${a.tipo} necesita "objetivo".`;
  if (['escribir', 'tecla', 'seleccionar', 'navegar', 'js'].includes(a.tipo) && (a.texto === undefined || a.texto === '') && a.tipo !== 'escribir') return `${a.tipo} necesita "texto".`;
  if (a.tipo === 'escribir' && a.texto === undefined) return 'escribir necesita "texto".';
  if (a.tipo === 'esperar' && a.ms === undefined) return 'esperar necesita "ms".';
  return null;
}

export const totalWaitMs = (actions: TestWebAction[]) => actions.reduce((n, a) => n + (a.tipo === 'esperar' ? a.ms ?? 0 : 0), 0);
