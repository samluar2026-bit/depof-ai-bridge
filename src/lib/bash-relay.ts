// Puente entre el MCP remoto y la terminal WebContainer abierta en el navegador.
// El MCP corre en un servidor sin procesos (no hay node ni npm ahí), así que cuando un
// comando necesita un proceso real se lo envía por Supabase Realtime a la terminal del
// espacio abierta en depof mcp, que lo ejecuta en WebContainer y devuelve la salida.

// Programas que existen dentro de WebContainer (jsh). python, pip y git no existen ahí.
export const WEBCONTAINER_PROGRAMS = ['node', 'npm', 'npx', 'pnpm', 'yarn', 'jsh', 'corepack'] as const;

export const RELAY_RUN_EVENT = 'run';
export const RELAY_RESULT_EVENT = 'result';
// El MCP espera como máximo esto; el modo navegador del MCP corta a los 55 s.
export const RELAY_WAIT_MS = 50_000;
// Límite de un comando enviado desde el MCP dentro de WebContainer.
export const RELAY_COMMAND_TIMEOUT_MS = 45_000;

export type RelayRun = { id: string; command: string; cwd?: string };
export type RelayResult =
  | { id: string; ok: true; exit_code: number; output: string; saved: string[]; warnings: string[] }
  | { id: string; ok: false; error: string };

export function relayChannelName(spaceId: string) {
  return `depof-bash:${spaceId}`;
}

// Devuelve true si algún tramo del comando (separado por && || ; |) empieza por un programa
// que solo existe en WebContainer, por ejemplo "npm install" o "ls && node index.js".
export function needsWebContainer(command: string) {
  const withoutQuotes = command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');
  return withoutQuotes.split(/&&|\|\||[;|\n]/).some(segment => {
    const words = segment.trim().split(/\s+/).filter(word => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
    const program = (words[0] ?? '').replace(/^\(+/, '').split('/').pop() ?? '';
    return (WEBCONTAINER_PROGRAMS as readonly string[]).includes(program);
  });
}

// Carpeta de trabajo relativa al espacio, sin salir de él.
export function relayCommandWithCwd(command: string, cwd?: string) {
  const dir = (cwd ?? '').trim().replace(/^\.\/+/, '').replace(/\/+$/, '');
  if (!dir || dir === '.') return command;
  if (dir.startsWith('/') || dir.split('/').some(part => part === '..' || part === '') || !/^[\w .@+-/]+$/.test(dir)) {
    throw new Error(`${cwd}: carpeta de trabajo no válida.`);
  }
  return `cd '${dir}' && ${command}`;
}
