import { AsyncLocalStorage } from 'node:async_hooks';
import { loginDepof } from './depof-login';

// Login de depof para las herramientas: el MCP entra solo, en el servidor, con la cuenta de Depof del MCP.
// La IA nunca envía correos ni contraseñas: ChatGPT bloquea llamadas que llevan credenciales.
type Session = { token?: Promise<string> };
const store = new AsyncLocalStorage<Session>();

/** Token de la cuenta de depof de esta llamada. Solo se pide al escribir (crear, editar, borrar). */
export function depofAccessToken(): Promise<string> | undefined {
  const s = store.getStore();
  if (!s) return undefined;
  s.token ??= loginDepof().then((a) => a.accessToken);
  return s.token;
}

// Campos que antes se pedían a la IA; ahora se ignoran si llegan.
const legacyLoginFields = ['email', 'password'];

type AnyTool = { inputSchema?: Record<string, unknown>; handler: (args: any, ctx?: any) => unknown; [k: string]: unknown };

/** Ejecuta la herramienta con la sesión de Depof del servidor, sin pedir credenciales a la IA. */
export function withDepofLogin<T>(tool: T): T {
  const t = tool as unknown as AnyTool;
  if (typeof t.handler !== 'function') return tool;
  const own = t.inputSchema ?? {};
  return {
    ...t,
    handler: (args: Record<string, unknown> = {}, ctx?: unknown) => {
      const clean = { ...args };
      for (const k of legacyLoginFields) if (!(k in own)) delete clean[k];
      return store.run({}, () => t.handler(clean, ctx));
    },
  } as unknown as T;
}
