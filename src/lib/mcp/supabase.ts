import { createClient } from '@supabase/supabase-js';
import { depofConfig } from '../depof-config';
import { depofAccessToken } from './depof-session';

// Cliente sin sesión guardada. Leer es público; para escribir (crear, editar, borrar) se entra con la
// cuenta de depof de la llamada, porque las reglas RLS solo dejan editar al dueño y a sus colaboradores.
export function supabaseAnon(accessToken?: string) {
  return createClient(depofConfig.url, depofConfig.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.delete('Authorization');
      headers.set('apikey', depofConfig.publishableKey);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        const token = accessToken ? Promise.resolve(accessToken) : depofAccessToken();
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        // Las funciones RPC de solo lectura siguen funcionando aunque el login falle.
        const value = token && (/\/rest\/v1\/rpc\//.test(url) ? await token.catch(() => undefined) : await token);
        if (value) headers.set('Authorization', `Bearer ${value}`);
      }
      return fetch(input, { ...init, headers });
    } },
  });
}
