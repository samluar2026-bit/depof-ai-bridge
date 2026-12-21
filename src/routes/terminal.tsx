// Terminal de un espacio abierta directamente desde depof (botón Terminal del espacio).
// /terminal?space=<uuid>&name=<nombre de depof>
import { createFileRoute, Link, ClientOnly, useHydrated } from '@tanstack/react-router';
import { Suspense, lazy, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { ArrowUpRight, Lock, Terminal as TerminalIcon } from 'lucide-react';
import { rolesOptions, spaceOptions } from '../lib/depof.queries';

const SpaceTerminal = lazy(() => import('../components/SpaceTerminal'));

export const Route = createFileRoute('/terminal')({
  validateSearch: z.object({ space: z.string().optional(), name: z.string().max(80).optional() }),
  head: () => ({ meta: [{ title: 'Terminal — depof mcp' }, { name: 'description', content: 'Terminal bash con node y npm para un espacio de depof.' }, { name: 'robots', content: 'noindex' }] }),
  component: TerminalPage,
});

const primaryButton = 'rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40';
const secondaryButton = 'inline-flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm hover:border-primary';
const isUuid = (v: string | undefined) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function TerminalPage() {
  const { space: spaceId, name: nameParam } = Route.useSearch();
  const hydrated = useHydrated();
  const [name, setName] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem('depof-mcp-name'); } catch { /* sin almacenamiento */ }
    const fromLink = nameParam?.trim();
    if (fromLink) { setName(fromLink); try { localStorage.setItem('depof-mcp-name', fromLink); } catch { /* sin almacenamiento */ } }
    else setName(stored);
    setInput(stored ?? '');
    setReady(true);
  }, [nameParam]);
  function save(value: string) { setName(value); try { localStorage.setItem('depof-mcp-name', value); } catch { /* sin almacenamiento */ } }

  const shell = (children: React.ReactNode) => <div className="min-h-screen bg-background text-foreground">
    <header className="flex items-center justify-between gap-3 border-b px-6 py-4"><Link to="/" className="flex items-center gap-2.5"><span className="font-mono text-2xl font-bold text-primary">depof</span><span className="rounded border border-primary/30 px-2 py-0.5 font-mono text-xs text-primary">MCP</span></Link>{name && <span className="truncate text-sm text-muted-foreground">Hola, {name}</span>}</header>
    <main className="mx-auto max-w-4xl p-6">{children}</main>
  </div>;

  if (!isUuid(spaceId)) return shell(<div className="rounded-lg border bg-card p-6"><h1 className="text-xl font-semibold">Falta el espacio</h1><p className="mt-2 text-sm text-muted-foreground">Abre la terminal con el botón Terminal de tu espacio en depof.</p><a className={`${secondaryButton} mt-4`} href="https://depof.lovable.app">Ir a depof <ArrowUpRight size={14} /></a></div>);
  if (!hydrated || !ready) return <div className="min-h-screen bg-background" role="status"><span className="sr-only">Cargando…</span></div>;
  if (!name) return shell(<form className="mx-auto mt-10 max-w-sm rounded-xl border bg-card p-8" onSubmit={e => { e.preventDefault(); if (input.trim()) save(input.trim()); }}>
    <h1 className="flex items-center gap-2 text-xl font-semibold"><TerminalIcon size={20} className="text-primary" />Terminal del espacio</h1>
    <p className="mt-2 text-sm text-muted-foreground">Escribe tu nombre de depof para abrir la terminal.</p>
    <input aria-label="Tu nombre" autoComplete="nickname" required maxLength={80} value={input} onChange={e => setInput(e.target.value)} placeholder="Tu nombre" className="mt-6 w-full rounded-md border bg-input px-3 py-2 text-foreground" />
    <button className={`${primaryButton} mt-4 w-full`}>Abrir terminal</button>
  </form>);
  return shell(<SpaceTerminalAccess spaceId={spaceId!} name={name} />);
}

function SpaceTerminalAccess({ spaceId, name }: { spaceId: string; name: string }) {
  const space = useQuery(spaceOptions(spaceId));
  const roles = useQuery(rolesOptions([spaceId], name));
  if (space.isPending || roles.isPending) return <p role="status" className="text-sm text-muted-foreground">Comprobando el espacio…</p>;
  if (space.data?.error || !space.data?.space) return <div role="alert" className="rounded-lg border bg-card p-6"><p>{space.data?.error ?? 'No se pudo cargar el espacio.'}</p><button className={`${secondaryButton} mt-3`} onClick={() => void space.refetch()}>Reintentar</button></div>;
  const s = space.data.space;
  const role = roles.data?.roles[spaceId] ?? 'visitor';
  const depofUrl = `https://depof.lovable.app/space/${spaceId}`;
  return <div>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="mb-1 flex items-center gap-2 text-xs text-primary"><TerminalIcon size={14} /> TERMINAL</div><h1 className="font-mono text-2xl font-semibold">{s.name}</h1><p className="mt-1 text-sm text-muted-foreground">de {s.owner_name}</p></div><a className={secondaryButton} href={depofUrl}>Volver al espacio <ArrowUpRight size={14} /></a></div>
    {roles.data?.error && <p role="alert" className="mt-4 text-sm text-destructive">{roles.data.error}</p>}
    {role === 'visitor'
      ? <div className="mt-6 rounded-lg border bg-card p-6"><h2 className="flex items-center gap-2 font-semibold"><Lock size={16} className="text-primary" />Modo lectura</h2><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Solo el dueño del espacio y los colaboradores aprobados pueden ejecutar comandos aquí. Si entraste con otro nombre, cámbialo; si no, pide unirte desde el espacio en depof.</p><div className="mt-4 flex flex-wrap gap-2"><a className={secondaryButton} href={depofUrl}>Pedir unirme en depof <ArrowUpRight size={14} /></a><button className={secondaryButton} onClick={() => { try { localStorage.removeItem('depof-mcp-name'); } catch { /* sin almacenamiento */ } window.location.href = `/terminal?space=${spaceId}`; }}>Cambiar de nombre</button></div></div>
      : <div className="mt-6"><ClientOnly fallback={<p role="status" className="text-sm text-muted-foreground">Preparando terminal…</p>}><Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando archivos y terminal…</p>}><SpaceTerminal spaceId={spaceId} spaceName={s.name} role={role} /></Suspense></ClientOnly></div>}
  </div>;
}
