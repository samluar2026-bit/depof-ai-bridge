// Lado servidor del puente: envía el comando a la terminal WebContainer abierta del espacio
// y espera su resultado. Usa solo el cliente anónimo de depof (clave publicable).
import { supabaseAnon } from './mcp/supabase';
import { RELAY_RESULT_EVENT, RELAY_RUN_EVENT, RELAY_WAIT_MS, relayChannelName, type RelayResult } from './bash-relay';

const SUBSCRIBE_TIMEOUT_MS = 8_000;
const PRESENCE_WAIT_MS = 3_000;

export const NO_TERMINAL_MESSAGE = 'No hay ninguna terminal abierta para este espacio. Para ejecutar node/npm, el dueño o un colaborador aprobado debe abrir https://depofmcp.lovable.app, entrar con su nombre, abrir el espacio y dejar su terminal abierta; después vuelve a intentarlo.';

export async function runInBrowserTerminal(spaceId: string, command: string, cwd?: string): Promise<Extract<RelayResult, { ok: true }>> {
  const client = supabaseAnon();
  const channel = client.channel(relayChannelName(spaceId), { config: { broadcast: { self: false, ack: true } } });
  const id = crypto.randomUUID();
  let resolveResult: (value: RelayResult) => void = () => undefined;
  const result = new Promise<RelayResult>(resolve => { resolveResult = resolve; });
  let presenceSeen: () => void = () => undefined;
  const presence = new Promise<void>(resolve => { presenceSeen = resolve; });
  const online = () => Object.keys(channel.presenceState()).length > 0;

  channel
    .on('broadcast', { event: RELAY_RESULT_EVENT }, ({ payload }) => {
      if (payload && (payload as RelayResult).id === id) resolveResult(payload as RelayResult);
    })
    .on('presence', { event: 'sync' }, () => { if (online()) presenceSeen(); });

  const timers: ReturnType<typeof setTimeout>[] = [];
  const wait = <T,>(ms: number, value: T) => new Promise<T>(resolve => { timers.push(setTimeout(() => resolve(value), ms)); });

  try {
    const subscribed = await Promise.race([
      new Promise<boolean>(resolve => channel.subscribe(status => {
        if (status === 'SUBSCRIBED') resolve(true);
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') resolve(false);
      })),
      wait(SUBSCRIBE_TIMEOUT_MS, false),
    ]);
    if (!subscribed) throw new Error('No se pudo conectar con la terminal del navegador (Realtime). Inténtalo de nuevo.');

    if (!online()) await Promise.race([presence, wait(PRESENCE_WAIT_MS, undefined)]);
    if (!online()) throw new Error(NO_TERMINAL_MESSAGE);

    const sent = await channel.send({ type: 'broadcast', event: RELAY_RUN_EVENT, payload: { id, command, cwd } });
    if (sent !== 'ok') throw new Error('No se pudo enviar el comando a la terminal del navegador.');

    const answer = await Promise.race([result, wait(RELAY_WAIT_MS, null)]);
    if (!answer) throw new Error(`La terminal del navegador no respondió en ${RELAY_WAIT_MS / 1000} s. El comando puede seguir ejecutándose allí; revisa la terminal.`);
    if (!answer.ok) throw new Error(answer.error);
    return answer;
  } finally {
    for (const timer of timers) clearTimeout(timer);
    await client.removeChannel(channel).catch(() => undefined);
  }
}
