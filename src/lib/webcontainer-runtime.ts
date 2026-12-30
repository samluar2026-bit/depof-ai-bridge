import { DEPOF_FILE_MAX_BYTES } from './depof-limits';
import type { WebContainer, WebContainerProcess, IFSWatcher } from '@webcontainer/api';
import { buildFileTree, type SourceFile } from './depof-bash-model';

const MAX_OUTPUT = 12000;
const MAX_FILES = 2000;
const MAX_TOTAL_CONTENT = 10_000_000;
const COMMAND_TIMEOUT_MS = 30_000;
type SaveFile = (path: string, content: string) => Promise<void>;
type SpaceState = { root: string; baseline: Map<string, string>; watcher?: IFSWatcher; timer?: ReturnType<typeof setTimeout>; sync?: Promise<unknown>; save: SaveFile };

let containerPromise: Promise<WebContainer> | undefined;
const spaces = new Map<string, SpaceState>();
const rootFor = (spaceId: string) => `spaces/${spaceId}`;

async function container() {
  if (typeof window === 'undefined') throw new Error('WebContainer solo funciona en el navegador.');
  if (!window.crossOriginIsolated) throw new Error('Esta página no tiene el aislamiento necesario para WebContainer. Recarga la página publicada.');
  containerPromise ??= import('@webcontainer/api').then(({ WebContainer }) => WebContainer.boot({ workdirName: 'depof', coep: 'require-corp' }));
  return containerPromise;
}

export async function prepareSpace(spaceId: string, files: SourceFile[], save: SaveFile, onError: (message: string) => void) {
  const instance = await container();
  const root = rootFor(spaceId);
  const previous = spaces.get(spaceId);
  previous?.watcher?.close();
  if (previous?.timer) clearTimeout(previous.timer);
  await previous?.sync?.catch(() => undefined);
  if (previous) await instance.fs.rm(root, { recursive: true, force: true });
  await instance.fs.mkdir(root, { recursive: true });
  await instance.mount(buildFileTree(files), { mountPoint: root });
  const state: SpaceState = { root, baseline: new Map(files.map(file => [file.path, file.content])), save };
  spaces.set(spaceId, state);
  state.watcher = instance.fs.watch(root, { recursive: true }, () => {
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => { void syncSpace(spaceId, save).catch(cause => onError(cause instanceof Error ? cause.message : 'No se pudieron guardar los cambios.')); }, 800);
  });
}

async function readVirtualFiles(state: SpaceState) {
  const instance = await container();
  const files = new Map<string, string>();
  const warnings: string[] = [];
  let total = 0;
  async function visit(directory: string, prefix = '') {
    const entries = await instance.fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) { await visit(`${directory}/${entry.name}`, `${path}/`); continue; }
      if (!entry.isFile()) continue;
      if (files.size >= MAX_FILES) throw new Error(`El espacio supera el límite de ${MAX_FILES} archivos sincronizables.`);
      const bytes = await instance.fs.readFile(`${directory}/${entry.name}`);
      if (bytes.byteLength > DEPOF_FILE_MAX_BYTES) { warnings.push(`${path}: supera 15 GB y no se guardó.`); continue; }
      if (bytes.includes(0)) { warnings.push(`${path}: es binario y no se guardó.`); continue; }
      let content: string;
      try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { warnings.push(`${path}: no es texto UTF-8 y no se guardó.`); continue; }
      total += content.length;
      if (total > MAX_TOTAL_CONTENT) throw new Error('Los cambios superan el límite total de 10 MB.');
      files.set(path, content);
    }
  }
  await visit(state.root);
  return { files, warnings };
}

export function syncSpace(spaceId: string, save?: SaveFile) {
  const state = spaces.get(spaceId);
  if (!state) return Promise.resolve({ saved: [] as string[], warnings: [] as string[] });
  if (save) state.save = save;
  const run = async () => {
    const { files, warnings } = await readVirtualFiles(state);
    const saved: string[] = [];
    for (const [path, content] of files) {
      if (state.baseline.get(path) === content) continue;
      await state.save(path, content);
      state.baseline.set(path, content);
      saved.push(path);
    }
    for (const path of state.baseline.keys()) if (!files.has(path)) warnings.push(`${path}: el borrado local no se aplicó a depof.`);
    return { saved, warnings: [...new Set(warnings)] };
  };
  const pending = (state.sync ?? Promise.resolve()).then(run, run);
  state.sync = pending;
  return pending;
}

export async function runSpaceCommand(spaceId: string, command: string, save: SaveFile, signal?: AbortSignal, timeoutMs = COMMAND_TIMEOUT_MS) {
  const instance = await container();
  const state = spaces.get(spaceId);
  if (!state) throw new Error('El espacio no está montado. Reabre la terminal.');
  const process = await instance.spawn('jsh', ['-c', command], { cwd: state.root });
  let output = '';
  const reader = process.output.getReader();
  const reading = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      output = `${output}${value}`.slice(-MAX_OUTPUT);
    }
  })();
  const abort = () => process.kill();
  signal?.addEventListener('abort', abort, { once: true });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const exitCode = await Promise.race([
      process.exit,
      new Promise<never>((_, reject) => { timeout = setTimeout(() => { process.kill(); reject(new Error(`El comando superó el límite de ${Math.round(timeoutMs / 1000)} segundos.`)); }, timeoutMs); }),
    ]);
    await reading;
    if (signal?.aborted) throw new Error('El comando fue cancelado.');
    const result = await syncSpace(spaceId, save);
    return { exitCode, output, ...result };
  } finally {
    if (timeout) clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export async function startSpaceShell(spaceId: string, terminal: { cols: number; rows: number }): Promise<WebContainerProcess> {
  const instance = await container();
  const state = spaces.get(spaceId);
  if (!state) throw new Error('El espacio no está montado.');
  return instance.spawn('jsh', { cwd: state.root, terminal });
}

export async function releaseSpace(spaceId: string, save: SaveFile) {
  const state = spaces.get(spaceId);
  if (!state) return;
  if (state.timer) clearTimeout(state.timer);
  await syncSpace(spaceId, save);
  state.watcher?.close();
}
