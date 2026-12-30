import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import { EXAMPLE_EMAIL, loginDepof } from './depof-login';

// Login real de depof para las herramientas: cada llamada lleva su propio correo y contraseña (opcionales).
type Session = { email?: string; password?: string; token?: Promise<string> };
const store = new AsyncLocalStorage<Session>();

/** Token de la cuenta de depof de esta llamada. Solo se pide al escribir (crear, editar, borrar). */
export function depofAccessToken(): Promise<string> | undefined {
  const s = store.getStore();
  if (!s) return undefined;
  s.token ??= loginDepof(s.email, s.password).then((a) => a.accessToken);
  return s.token;
}

const loginFields = {
  email: z.string().max(120).optional().describe(`Correo de depof para guardar cambios (opcional, puede ser inventado, termina en @depof.bit). Por defecto ${EXAMPLE_EMAIL}.`),
  password: z.string().max(100).optional().describe('Contraseña de depof (opcional, puede ser inventada, mínimo 6 caracteres).'),
};

type AnyTool = { inputSchema?: Record<string, unknown>; handler: (args: any, ctx?: any) => unknown; [k: string]: unknown };

/** Añade correo y contraseña opcionales a una herramienta y la ejecuta con esa cuenta. */
export function withDepofLogin<T>(tool: T): T {
  const t = tool as unknown as AnyTool;
  if (typeof t.handler !== 'function') return tool;
  const inputSchema = { ...(t.inputSchema ?? {}) };
  for (const [k, v] of Object.entries(loginFields)) if (!(k in inputSchema)) inputSchema[k] = v;
  return {
    ...t,
    inputSchema,
    handler: (args: Record<string, unknown> = {}, ctx?: unknown) => {
      const session: Session = {};
      if (typeof args['email'] === 'string') session.email = args['email'];
      if (typeof args['password'] === 'string') session.password = args['password'];
      return store.run(session, () => t.handler(args, ctx));
    },
  } as unknown as T;
}
