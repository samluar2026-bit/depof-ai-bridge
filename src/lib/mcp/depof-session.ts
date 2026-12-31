import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import { AI_ACCOUNTS, AI_IDS, detectAi, loginAi, type AiId } from './depof-login';

// Login de depof para las herramientas: el MCP entra solo, en el servidor, con la cuenta de Depof del MCP.
// La IA nunca envía correos ni contraseñas: ChatGPT bloquea llamadas que llevan credenciales.
type Session = { ai?: AiId; token?: Promise<string> };
const store = new AsyncLocalStorage<Session>();

/** Token de la cuenta de depof de esta llamada. Solo se pide al escribir (crear, editar, borrar). */
export function depofAccessToken(): Promise<string> | undefined {
  const s = store.getStore();
  if (!s) return undefined;
  s.token ??= loginAi(s.ai).then((a) => a.accessToken);
  return s.token;
}

// Campos que antes se pedían a la IA; ahora se ignoran si llegan.
const legacyLoginFields = ['email', 'password'];

/** Campo «ia»: la IA dice quién es y el MCP usa su cuenta propia de depof (ChatGPT, Claude, Cursor…). */
export const iaField = z.enum(AI_IDS).optional().describe(`Quién eres tú, la IA que llama (${AI_IDS.join(', ')}). Los espacios que crees quedan a tu nombre de depof (${Object.values(AI_ACCOUNTS).join(', ')}) y solo tú puedes editarlos. No es una credencial. Sin ia se usa la cuenta de ejemplo.`);

/** Sesión de una llamada con la IA indicada (o detectada por el nombre del cliente MCP). */
export function sessionFor(args: Record<string, unknown>, ctx?: unknown): Session {
  const clientName = (ctx as { client?: { info?: { name?: string; title?: string } } } | undefined)?.client?.info;
  const ai = detectAi(typeof args['ia'] === 'string' ? args['ia'] : undefined) ?? detectAi(clientName?.title) ?? detectAi(clientName?.name);
  return ai ? { ai } : {};
}

export function sessionAi(): AiId | undefined { return store.getStore()?.ai; }

type AnyTool = { inputSchema?: Record<string, unknown>; handler: (args: any, ctx?: any) => unknown; [k: string]: unknown };

/** Ejecuta la herramienta con la sesión de Depof del servidor, sin pedir credenciales a la IA. */
export function withDepofLogin<T>(tool: T): T {
  const t = tool as unknown as AnyTool;
  if (typeof t.handler !== 'function') return tool;
  const own = t.inputSchema ?? {};
  const inputSchema = 'ia' in own ? own : { ...own, ia: iaField };
  return {
    ...t,
    inputSchema,
    handler: (args: Record<string, unknown> = {}, ctx?: unknown) => {
      const clean = { ...args };
      for (const k of legacyLoginFields) if (!(k in own)) delete clean[k];
      const session = sessionFor(clean, ctx);
      if (!('ia' in own)) delete clean['ia'];
      return store.run(session, () => t.handler(clean, ctx));
    },
  } as unknown as T;
}
