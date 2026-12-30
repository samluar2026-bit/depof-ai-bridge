import { createClient } from '@supabase/supabase-js';
import { depofConfig } from '../depof-config';

// Cuenta de ejemplo compartida: se usa si la IA no da correo ni contraseña.
export const EXAMPLE_EMAIL = 'example@depof.bit';
const EXAMPLE_PASSWORD = 'example123';

// Entra a depof con correo y contraseña (igual que la web). Si la cuenta no existe, la crea (correo inventado).
// Devuelve el nombre de depof de esa cuenta, que es el dueño de los espacios.
export async function loginDepof(email?: string, password?: string) {
  const mail = (email ?? '').trim().toLowerCase() || EXAMPLE_EMAIL;
  const pass = (password ?? '').trim() || (mail === EXAMPLE_EMAIL ? EXAMPLE_PASSWORD : '');
  if (!/^[^\s@]+@depof\.bit$/.test(mail)) throw new Error('El correo debe terminar en @depof.bit (por ejemplo example@depof.bit). Puedes inventarlo.');
  if (pass.length < 6) throw new Error('Falta la contraseña (mínimo 6 caracteres). Puedes inventarla.');
  const auth = createClient(depofConfig.url, depofConfig.publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth;
  let { data, error } = await auth.signInWithPassword({ email: mail, password: pass });
  if (error || !data.session) {
    const up = await auth.signUp({ email: mail, password: pass });
    if (up.data.session) data = up.data as typeof data;
    else if (up.error && /registered|exists/i.test(up.error.message)) throw new Error('Ese correo ya existe y la contraseña no es correcta.');
    else throw new Error('No se pudo entrar a depof: ' + (up.error?.message ?? error?.message ?? 'sin sesión'));
  }
  const r = await fetch(`${depofConfig.url}/functions/v1/depof-identity`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: depofConfig.publishableKey },
    body: JSON.stringify({ action: 'me', accessToken: data.session!.access_token }),
  });
  const body = await r.json().catch(() => ({})) as { name?: string; error?: string };
  if (!r.ok || !body.name) throw new Error(body.error ?? 'No se pudo leer tu nombre de depof.');
  return { email: mail, name: body.name, accessToken: data.session!.access_token };
}
