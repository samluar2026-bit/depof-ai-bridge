import { useEffect, useRef, useState } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useWebMCP } from 'use-webmcp-tool';
import { Terminal as TerminalIcon, Play, Save, AlertCircle } from 'lucide-react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { sourcesOptions } from '../lib/depof.queries';
import { saveTerminalFile } from '../lib/depof.functions';
import { compactTerminalOutput, terminalCommandSchema, type DepofRole } from '../lib/depof-bash-model';
import { runWebMCPTool } from '../lib/webmcp-telemetry';
import { prepareSpace, runSpaceCommand, startSpaceShell, syncSpace, releaseSpace } from '../lib/webcontainer-runtime';
import { supabaseAnon } from '../lib/mcp/supabase';
import { RELAY_COMMAND_TIMEOUT_MS, RELAY_RESULT_EVENT, RELAY_RUN_EVENT, relayChannelName, type RelayResult, type RelayRun } from '../lib/bash-relay';

const primaryButton = 'inline-flex items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40';
const secondaryButton = 'inline-flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm hover:border-primary disabled:opacity-40';

export default function SpaceTerminal({ spaceId, spaceName, role }: { spaceId: string; spaceName: string; role: Exclude<DepofRole, 'visitor'> }) {
  const { data } = useSuspenseQuery(sourcesOptions(spaceId));
  const terminalElement = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const running = useRef(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [command, setCommand] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Iniciando WebContainer…');
  const [relayOnline, setRelayOnline] = useState(false);
  const relayRunner = useRef<(run: RelayRun) => Promise<RelayResult>>(async run => ({ id: run.id, ok: false, error: 'La terminal todavía no está lista.' }));

  async function saveFile(path: string, content: string) {
    const result = await saveTerminalFile({ data: { spaceId, path, content } });
    if (result.error) throw new Error(result.error);
  }

  async function synchronize() {
    setBusy(true);
    setError('');
    try {
      const result = await syncSpace(spaceId, saveFile);
      setStatus(result.saved.length ? `${result.saved.length} archivo(s) guardado(s) en depof.` : 'No hay cambios de texto pendientes.');
      if (result.warnings.length) setError(result.warnings.join(' '));
      return result;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudieron guardar los cambios.';
      setError(message);
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (data.error) { setError(data.error); setStatus('No se pudieron cargar los archivos.'); return; }
    let disposed = false;
    let shell: ReturnType<typeof startSpaceShell> | null = null;
    let writer: WritableStreamDefaultWriter<string> | null = null;
    let fit: FitAddon | null = null;
    let observer: ResizeObserver | null = null;
    const term = new Terminal({
      convertEol: true,
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 13,
      theme: Object.fromEntries(['background', 'foreground', 'primary'].map(name => [name === 'primary' ? 'cursor' : name, getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim()])),
      allowProposedApi: true,
    });
    terminal.current = term;
    fit = new FitAddon();
    term.loadAddon(fit);
    if (terminalElement.current) term.open(terminalElement.current);
    term.writeln(`depof · ${spaceName}`);
    term.writeln('Shell jsh de WebContainer. Escribe `help` para ver los comandos disponibles.\r');
    const input = term.onData(data => { void writer?.write(data).catch(() => undefined); });
    const resize = term.onResize(size => { void shell?.then(process => process.resize(size)).catch(() => undefined); });
    const start = async () => {
      try {
        await prepareSpace(spaceId, data.files, saveFile, message => { if (!disposed) setError(message); });
        if (disposed) return;
        fit?.fit();
        shell = startSpaceShell(spaceId, { cols: term.cols, rows: term.rows });
        const process = await shell;
        if (disposed) { process.kill(); return; }
        writer = process.input.getWriter();
        const output = process.output.getReader();
        const pump = async () => {
          try { while (true) { const { done, value } = await output.read(); if (done) break; term.write(value); } } catch { /* Closing the shell ends the stream. */ }
        };
        void pump();
        setReady(true);
        setStatus('Terminal lista. Los cambios de texto se guardan automáticamente.');
        term.focus();
        observer = new ResizeObserver(() => fit?.fit());
        if (terminalElement.current) observer.observe(terminalElement.current);
      } catch (cause) {
        if (!disposed) { setError(cause instanceof Error ? cause.message : 'No se pudo iniciar WebContainer.'); setStatus('Terminal no disponible.'); }
      }
    };
    void start();
    return () => {
      disposed = true;
      input.dispose(); resize.dispose(); observer?.disconnect();
      void writer?.close().catch(() => undefined); writer = null;
      void shell?.then(process => process.kill()).catch(() => undefined);
      void releaseSpace(spaceId, saveFile).catch(() => undefined);
      term.dispose(); terminal.current = null;
    };
  }, [spaceId]);

  async function execute(rawCommand: string, signal?: AbortSignal) {
    const parsed = terminalCommandSchema.parse(rawCommand);
    if (!ready) throw new Error('La terminal todavía no está lista.');
    if (running.current) throw new Error('Ya hay un comando en ejecución. Espera a que termine.');
    running.current = true; setBusy(true); setError('');
    try {
      terminal.current?.write(`\r\n$ ${parsed}\r\n`);
      const result = await runSpaceCommand(spaceId, parsed, saveFile, signal);
      terminal.current?.write(`${result.output}\r\n`);
      const warnings = result.warnings.length ? ` ${result.warnings.join(' ')}` : '';
      setStatus(`Código de salida ${result.exitCode}. ${result.saved.length} archivo(s) guardado(s).`);
      if (warnings) setError(warnings.trim());
      return `Código de salida ${result.exitCode}. ${result.saved.length} archivo(s) guardado(s) en depof.${warnings}\n${compactTerminalOutput(result.output) || '(sin salida)'}`;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo ejecutar el comando.';
      setError(message);
      throw cause;
    } finally { running.current = false; setBusy(false); }
  }

  // Comandos node/npm que llegan desde el MCP remoto: se ejecutan aquí, en WebContainer.
  relayRunner.current = async (run: RelayRun): Promise<RelayResult> => {
    try {
      const parsed = terminalCommandSchema.parse(run.command);
      if (!ready) throw new Error('La terminal todavía no está lista.');
      if (running.current) throw new Error('La terminal del navegador ya está ejecutando otro comando. Espera a que termine.');
      running.current = true; setBusy(true); setError('');
      try {
        terminal.current?.write(`\r\n$ ${parsed}   # IA vía MCP\r\n`);
        const result = await runSpaceCommand(spaceId, parsed, saveFile, undefined, RELAY_COMMAND_TIMEOUT_MS);
        terminal.current?.write(`${result.output}\r\n`);
        setStatus(`IA (MCP): código de salida ${result.exitCode}. ${result.saved.length} archivo(s) guardado(s).`);
        if (result.warnings.length) setError(result.warnings.join(' '));
        return { id: run.id, ok: true, exit_code: result.exitCode, output: compactTerminalOutput(result.output, 10000), saved: result.saved, warnings: result.warnings };
      } finally { running.current = false; setBusy(false); }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo ejecutar el comando.';
      setError(message);
      return { id: run.id, ok: false, error: message };
    }
  };

  useEffect(() => {
    if (!ready) return;
    const client = supabaseAnon();
    const channel = client.channel(relayChannelName(spaceId), { config: { presence: { key: `terminal-${crypto.randomUUID()}` }, broadcast: { self: false } } });
    channel.on('broadcast', { event: RELAY_RUN_EVENT }, ({ payload }) => {
      const run = payload as RelayRun;
      if (!run || typeof run.id !== 'string' || typeof run.command !== 'string') return;
      void relayRunner.current(run).then(result => channel.send({ type: 'broadcast', event: RELAY_RESULT_EVENT, payload: result }));
    });
    channel.subscribe(state => {
      if (state === 'SUBSCRIBED') { void channel.track({ space_id: spaceId, at: Date.now() }); setRelayOnline(true); }
      else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') setRelayOnline(false);
    });
    return () => { setRelayOnline(false); void client.removeChannel(channel); };
  }, [ready, spaceId]);

  useWebMCP({
    name: 'depofbash_comande',
    description: 'Ejecuta un comando en el shell jsh de WebContainer para este espacio abierto. Guarda en depof los archivos de texto nuevos o modificados; no sincroniza borrados. Úsalo solo cuando el usuario pida ejecutar comandos.',
    inputSchema: { type: 'object', properties: { command: { type: 'string', minLength: 1, maxLength: 4000, description: 'Comando de shell que ejecutar en la carpeta del espacio.' } }, required: ['command'], additionalProperties: false },
    annotations: { consequentialHint: true, untrustedContentHint: true },
    enabled: ready,
    execute: ({ command }: { command: string }, { signal }: { signal: AbortSignal }) => runWebMCPTool('depofbash_comande', () => execute(command, signal)),
  });

  return <section aria-label={`Terminal de ${spaceName}`} className="mt-4 rounded-lg border bg-background p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-sm font-semibold"><TerminalIcon size={16} className="text-primary" />depofbash_comande<span className="rounded bg-secondary px-2 py-0.5 text-xs font-normal text-muted-foreground">{role === 'owner' ? 'Dueño' : 'Colaborador'}</span></div><button className={secondaryButton} disabled={!ready || busy} onClick={() => { void synchronize().catch(() => undefined); }}><Save size={14} />Guardar ahora</button></div>
    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">WebContainer en este navegador · shell jsh con comandos bash habituales · sin servidor Linux.</p>
    <div ref={terminalElement} aria-label="Terminal interactiva" className="mt-3 h-64 overflow-hidden rounded-md border bg-input p-2" />
    <p role="status" className="mt-2 text-xs text-muted-foreground">{status}</p>
    {error && <p role="alert" className="mt-2 flex items-start gap-2 text-xs text-destructive"><AlertCircle size={14} className="mt-0.5 shrink-0" />{error}</p>}
    <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={event => { event.preventDefault(); void execute(command).then(() => setCommand('')).catch(() => undefined); }}>
      <label className="sr-only" htmlFor={`command-${spaceId}`}>Comando para la IA o ejecución directa</label>
      <input id={`command-${spaceId}`} value={command} onChange={event => setCommand(event.target.value)} maxLength={4000} required placeholder="Ejemplo: ls -la" className="min-w-0 flex-1 rounded-md border bg-input px-3 py-2 font-mono text-xs" />
      <button className={primaryButton} disabled={!ready || busy}><Play size={14} />Ejecutar</button>
    </form>
    <p className="mt-2 text-xs text-muted-foreground">{relayOnline ? <span className="text-primary">● Conectada al MCP: la IA puede ejecutar node y npm aquí.</span> : '○ Conectando con el MCP…'}</p>
    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">La IA puede usar este comando con la página abierta. Los archivos de texto se guardan con historial; <span className="font-mono">rm</span> no borra el archivo remoto.</p>
  </section>;
}
