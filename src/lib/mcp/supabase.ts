import { createClient } from '@supabase/supabase-js';
import { depofConfig } from '../depof-config';

// Fresh anonymous client: never forward caller credentials or persist a session.
export function supabaseAnon() {
  return createClient(depofConfig.url, depofConfig.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.delete('Authorization');
      headers.set('apikey', depofConfig.publishableKey);
      return fetch(input, { ...init, headers });
    } },
  });
}
