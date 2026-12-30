// Server-side shell for the remote MCP tool depofbash_comande.
// It runs common bash commands over a space's files in memory (no Linux process),
// then reports the file changes so the caller can save them to depof with version history.
// node and npm are built in (see node-runtime.ts), so they work without any open browser.
import { runNode, runNpm, npx, runBin, type Vfs } from './node-runtime';
import { assertDepofFileSize } from './depof-limits';

export type ShellChanges = { written: Map<string, string>; deleted: Set<string>; folders: Set<string> };
export type ShellResult = { output: string; exit_code: number; cwd: string; changes: ShellChanges };
type Ctx = { files: Map<string, string>; folders: Set<string>; cwd: string; changes: ShellChanges; compile?: ((files: { path: string; content: string }[]) => unknown) | undefined; depth: number };
type Out = { out: string; code: number };

const MAX_OUTPUT = 6000;

export const SHELL_HELP = `depofbash_comande — shell bash del MCP de depof (se ejecuta sobre los archivos del espacio)
Comandos: help, pwd, cd, ls [-a] [-l], tree, cat, head [-n N], tail [-n N], wc [-l|-w|-c], grep [-i] [-n] [-r] [-v] [-c] patrón [rutas],
find [ruta] [-name patrón] [-type f|d], echo [-n], touch, mkdir [-p], rm [-f], mv, cp, sed -i 's/a/b/g' archivo, compile
Operadores: && || ; | > >> y comillas '…' "…".
node archivo.js | node -e "código" | node -p "expr" | node -v: node integrado (JavaScript real con fs, path, process y paquetes npm desde esm.sh).
npm|pnpm|yarn init -y, install|add [paquetes] [-D], uninstall, ls, view, search, run <script>, start, test, outdated: npm integrado con el registro real de npm.
Si la terminal del espacio está abierta en depof mcp, node/npm/npx se ejecutan allí con WebContainer (node completo). python, pip y git no están disponibles.`;

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let has = false;
  let i = 0;
  const push = () => { if (has) tokens.push(cur); cur = ''; has = false; };
  while (i < input.length) {
    const c = input[i];
    if (c === "'") { const end = input.indexOf("'", i + 1); if (end < 0) throw new Error('Comilla simple sin cerrar.'); cur += input.slice(i + 1, end); has = true; i = end + 1; continue; }
    if (c === '"') {
      let j = i + 1; let s = '';
      while (j < input.length && input[j] !== '"') { if (input[j] === '\\' && j + 1 < input.length && '"\\$`'.includes(input[j + 1])) { s += input[j + 1]; j += 2; } else { s += input[j]; j++; } }
      if (j >= input.length) throw new Error('Comilla doble sin cerrar.');
      cur += s; has = true; i = j + 1; continue;
    }
    if (c === '\\' && i + 1 < input.length) { cur += input[i + 1]; has = true; i += 2; continue; }
    if (c === ' ' || c === '\t') { push(); i++; continue; }
    if (c === '\n') { push(); tokens.push('\u0000;'); i++; continue; }
    const two = input.slice(i, i + 2);
    if (two === '&&' || two === '||' || two === '>>') { push(); tokens.push('\u0000' + two); i += 2; continue; }
    if (c === ';' || c === '|' || c === '>') { push(); tokens.push('\u0000' + c); i++; continue; }
    cur += c; has = true; i++;
  }
  push();
  return tokens;
}

const isOp = (t: string) => t.startsWith('\u0000');
const op = (t: string) => t.slice(1);

function resolve(ctx: Ctx, p: string): string {
  const parts = (p.startsWith('/') ? [] : ctx.cwd ? ctx.cwd.split('/') : []);
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (!parts.length) throw new Error(`${p}: no se puede salir del espacio.`); parts.pop(); continue; }
    parts.push(seg);
  }
  return parts.join('/');
}

function isDir(ctx: Ctx, path: string) {
  if (path === '') return true;
  if (ctx.folders.has(path)) return true;
  const prefix = path + '/';
  for (const f of ctx.files.keys()) if (f.startsWith(prefix)) return true;
  return false;
}

function children(ctx: Ctx, dir: string) {
  const prefix = dir ? dir + '/' : '';
  const names = new Map<string, boolean>();
  const all = [...ctx.files.keys(), ...ctx.folders];
  for (const p of all) {
    if (!p.startsWith(prefix) || p === dir) continue;
    const rest = p.slice(prefix.length);
    const [name, ...more] = rest.split('/');
    names.set(name, (names.get(name) ?? false) || more.length > 0 || ctx.folders.has(prefix + name));
  }
  return [...names.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function ensureParents(ctx: Ctx, path: string) {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    const folder = parts.slice(0, i).join('/');
    if (ctx.files.has(folder)) throw new Error(`${folder}: no es una carpeta.`);
    if (!ctx.folders.has(folder)) { ctx.folders.add(folder); ctx.changes.folders.add(folder); }
  }
}

function writeFile(ctx: Ctx, path: string, content: string) {
  if (!path) throw new Error('Ruta vacía.');
  if (isDir(ctx, path)) throw new Error(`${path}: es una carpeta.`);
  assertDepofFileSize(content, path);
  ensureParents(ctx, path);
  ctx.files.set(path, content);
  ctx.changes.written.set(path, content);
  ctx.changes.deleted.delete(path);
}

function readFile(ctx: Ctx, arg: string) {
  const path = resolve(ctx, arg);
  const content = ctx.files.get(path);
  if (content === undefined) throw new Error(isDir(ctx, path) ? `${arg}: es una carpeta.` : `${arg}: no existe el archivo.`);
  return content;
}

function globToRegex(glob: string) {
  return new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
}

function walk(ctx: Ctx, dir: string): { path: string; dir: boolean }[] {
  const out: { path: string; dir: boolean }[] = [];
  for (const [name, d] of children(ctx, dir)) {
    const p = dir ? `${dir}/${name}` : name;
    out.push({ path: p, dir: d });
    if (d) out.push(...walk(ctx, p));
  }
  return out;
}

const rel = (ctx: Ctx, p: string) => (ctx.cwd && p.startsWith(ctx.cwd + '/') ? p.slice(ctx.cwd.length + 1) : ctx.cwd ? '/' + p : p);
const lines = (s: string) => { const l = s.split('\n'); if (l.at(-1) === '') l.pop(); return l; };
const join = (l: string[]) => (l.length ? l.join('\n') + '\n' : '');

function takeN(args: string[], def: number) {
  let n = def; const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-n') { n = parseInt(args[++i] ?? '', 10); }
    else if (/^-n\d+$/.test(a)) n = parseInt(a.slice(2), 10);
    else if (/^-\d+$/.test(a)) n = parseInt(a.slice(1), 10);
    else rest.push(a);
  }
  if (!Number.isFinite(n) || n < 0) throw new Error('Número de líneas no válido.');
  return { n, rest };
}

function flags(args: string[], allowed: string) {
  const set = new Set<string>(); const rest: string[] = [];
  let done = false;
  for (const a of args) {
    if (!done && a === '--') { done = true; continue; }
    if (!done && /^-[a-zA-Z]+$/.test(a)) { for (const f of a.slice(1)) { if (!allowed.includes(f)) throw new Error(`opción no admitida: -${f}`); set.add(f); } }
    else rest.push(a);
  }
  return { set, rest };
}

async function run(ctx: Ctx, argv: string[], stdin: string | null): Promise<Out> {
  const [cmd, ...args] = argv;
  const ok = (out = ''): Out => ({ out, code: 0 });
  switch (cmd) {
    case 'help': return ok(SHELL_HELP + '\n');
    case 'pwd': return ok('/' + ctx.cwd + '\n');
    case 'cd': {
      const target = resolve(ctx, args[0] ?? '/');
      if (!isDir(ctx, target)) throw new Error(`cd: ${args[0]}: no es una carpeta.`);
      ctx.cwd = target; return ok();
    }
    case 'ls': {
      const { set, rest } = flags(args, 'alh1');
      const targets = rest.length ? rest : ['.'];
      const parts: string[] = [];
      for (const t of targets) {
        const p = resolve(ctx, t);
        if (ctx.files.has(p)) { parts.push(set.has('l') ? `-  ${String(ctx.files.get(p)!.length).padStart(8)}  ${t}` : t); continue; }
        if (!isDir(ctx, p)) throw new Error(`ls: ${t}: no existe.`);
        const entries = children(ctx, p).map(([name, d]) => {
          const full = p ? `${p}/${name}` : name;
          return set.has('l') ? `${d ? 'd' : '-'}  ${String(d ? 0 : ctx.files.get(full)?.length ?? 0).padStart(8)}  ${name}${d ? '/' : ''}` : `${name}${d ? '/' : ''}`;
        });
        if (targets.length > 1) parts.push(`${t}:`);
        parts.push(...entries);
      }
      return ok(join(parts));
    }
    case 'tree': {
      const base = resolve(ctx, args[0] ?? '.');
      if (!isDir(ctx, base)) throw new Error(`tree: ${args[0]}: no es una carpeta.`);
      const out = [base ? base : '.'];
      const draw = (dir: string, pre: string) => { const ch = children(ctx, dir); ch.forEach(([n, d], i) => { const last = i === ch.length - 1; out.push(`${pre}${last ? '└── ' : '├── '}${n}${d ? '/' : ''}`); if (d) draw(dir ? `${dir}/${n}` : n, pre + (last ? '    ' : '│   ')); }); };
      draw(base, '');
      return ok(join(out));
    }
    case 'cat': {
      if (!args.length) return ok(stdin ?? '');
      return ok(args.map(a => readFile(ctx, a)).join(''));
    }
    case 'head': case 'tail': {
      const { n, rest } = takeN(args, 10);
      const src = rest.length ? readFile(ctx, rest[0]) : stdin ?? '';
      const l = lines(src);
      return ok(join(cmd === 'head' ? l.slice(0, n) : n === 0 ? [] : l.slice(-n)));
    }
    case 'wc': {
      const { set, rest } = flags(args, 'lwc');
      const count = (s: string, name: string) => {
        const vals: number[] = [];
        const all = set.size === 0;
        if (all || set.has('l')) vals.push((s.match(/\n/g) ?? []).length);
        if (all || set.has('w')) vals.push(s.split(/\s+/).filter(Boolean).length);
        if (all || set.has('c')) vals.push(s.length);
        return vals.join(' ') + (name ? ` ${name}` : '');
      };
      return ok(join(rest.length ? rest.map(a => count(readFile(ctx, a), a)) : [count(stdin ?? '', '')]));
    }
    case 'grep': {
      const { set, rest } = flags(args, 'inrRvcl');
      const pattern = rest.shift();
      if (pattern === undefined) throw new Error('grep: falta el patrón.');
      let re: RegExp;
      try { re = new RegExp(pattern, set.has('i') ? 'i' : ''); } catch { throw new Error('grep: patrón no válido.'); }
      const match = (l: string) => re.test(l) !== set.has('v');
      const results: string[] = [];
      let found = false;
      const scan = (content: string, name: string | null) => {
        const hits: string[] = [];
        lines(content).forEach((l, i) => { if (match(l)) hits.push(`${name !== null ? name + ':' : ''}${set.has('n') ? i + 1 + ':' : ''}${l}`); });
        if (hits.length) found = true;
        if (set.has('l')) { if (hits.length && name) results.push(name); }
        else if (set.has('c')) results.push(`${name !== null ? name + ':' : ''}${hits.length}`);
        else results.push(...hits);
      };
      if (!rest.length && stdin !== null && !set.has('r') && !set.has('R')) scan(stdin, null);
      else {
        const targets = rest.length ? rest : ['.'];
        const paths: string[] = [];
        for (const t of targets) {
          const p = resolve(ctx, t);
          if (ctx.files.has(p)) paths.push(p);
          else if (isDir(ctx, p)) { if (!set.has('r') && !set.has('R')) throw new Error(`grep: ${t}: es una carpeta (usa -r).`); paths.push(...walk(ctx, p).filter(e => !e.dir).map(e => e.path)); }
          else throw new Error(`grep: ${t}: no existe.`);
        }
        const showName = paths.length > 1 || set.has('r') || set.has('R');
        for (const p of paths) scan(ctx.files.get(p)!, showName ? rel(ctx, p) : null);
      }
      return { out: join(results), code: found ? 0 : 1 };
    }
    case 'find': {
      let start = '.'; let name: RegExp | null = null; let type: string | null = null;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '-name' || args[i] === '-iname') { const g = args[++i]; if (!g) throw new Error('find: falta el patrón de -name.'); name = new RegExp(globToRegex(g).source, args[i - 1] === '-iname' ? 'i' : ''); }
        else if (args[i] === '-type') { type = args[++i] ?? null; if (type !== 'f' && type !== 'd') throw new Error('find: -type admite f o d.'); }
        else if (!args[i].startsWith('-')) start = args[i];
        else throw new Error(`find: opción no admitida ${args[i]}`);
      }
      const base = resolve(ctx, start);
      if (!isDir(ctx, base) && !ctx.files.has(base)) throw new Error(`find: ${start}: no existe.`);
      const prefix = start.replace(/\/$/, '');
      const entries = ctx.files.has(base) ? [{ path: base, dir: false }] : [{ path: base, dir: true }, ...walk(ctx, base)];
      const out = entries.filter(e => (!type || (type === 'd') === e.dir) && (!name || name.test(e.path.split('/').at(-1) ?? '.'))).map(e => e.path === base ? prefix : prefix + '/' + e.path.slice(base ? base.length + 1 : 0));
      return ok(join(out));
    }
    case 'echo': {
      let a = args; let nl = true;
      if (a[0] === '-n') { nl = false; a = a.slice(1); }
      if (a[0] === '-e') { a = a.slice(1).map(s => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t')); }
      return ok(a.join(' ') + (nl ? '\n' : ''));
    }
    case 'touch': {
      if (!args.length) throw new Error('touch: falta la ruta.');
      for (const a of args) { const p = resolve(ctx, a); if (!ctx.files.has(p)) writeFile(ctx, p, ''); }
      return ok();
    }
    case 'mkdir': {
      const { set, rest } = flags(args, 'p');
      if (!rest.length) throw new Error('mkdir: falta la ruta.');
      for (const a of rest) {
        const p = resolve(ctx, a);
        if (!p) continue;
        if (ctx.files.has(p)) throw new Error(`mkdir: ${a}: ya existe un archivo.`);
        if (isDir(ctx, p)) { if (!set.has('p')) throw new Error(`mkdir: ${a}: ya existe.`); continue; }
        const parent = p.split('/').slice(0, -1).join('/');
        if (!set.has('p') && !isDir(ctx, parent)) throw new Error(`mkdir: ${a}: no existe la carpeta superior (usa -p).`);
        ensureParents(ctx, p + '/x');
      }
      return ok();
    }
    case 'rm': {
      const { set, rest } = flags(args, 'frR');
      if (!rest.length) throw new Error('rm: falta la ruta.');
      for (const a of rest) {
        const p = resolve(ctx, a);
        if (ctx.files.has(p)) { ctx.files.delete(p); ctx.changes.written.delete(p); ctx.changes.deleted.add(p); continue; }
        if (isDir(ctx, p)) {
          if (!set.has('r') && !set.has('R')) throw new Error(`rm: ${a}: es una carpeta (usa -r).`);
          if (!p) throw new Error('rm: no se puede borrar la raíz del espacio.');
          for (const e of walk(ctx, p)) if (!e.dir) { ctx.files.delete(e.path); ctx.changes.written.delete(e.path); ctx.changes.deleted.add(e.path); }
          continue;
        }
        if (!set.has('f')) throw new Error(`rm: ${a}: no existe.`);
      }
      return ok();
    }
    case 'cp': case 'mv': {
      const { rest } = flags(args, 'rf');
      if (rest.length !== 2) throw new Error(`${cmd}: uso: ${cmd} origen destino`);
      const src = resolve(ctx, rest[0]);
      const content = ctx.files.get(src);
      if (content === undefined) throw new Error(`${cmd}: ${rest[0]}: solo se admiten archivos.`);
      let dst = resolve(ctx, rest[1]);
      if (isDir(ctx, dst)) dst = dst ? `${dst}/${src.split('/').at(-1)}` : src.split('/').at(-1)!;
      if (dst === src) return ok();
      writeFile(ctx, dst, content);
      if (cmd === 'mv') { ctx.files.delete(src); ctx.changes.written.delete(src); ctx.changes.deleted.add(src); }
      return ok();
    }
    case 'sed': {
      const { set, rest } = flags(args, 'i');
      const expr = rest.shift();
      const m = expr?.match(/^s(.)(.*?)\1(.*?)\1([gi]*)$/s);
      if (!m) throw new Error("sed: solo se admite la forma 's/buscar/reemplazar/g'.");
      let re: RegExp;
      try { re = new RegExp(m[2], m[4]); } catch { throw new Error('sed: patrón no válido.'); }
      const apply = (s: string) => lines(s).map(l => l.replace(re, m[3].replace(/\\\//g, '/'))).join('\n') + (s.endsWith('\n') ? '\n' : '');
      if (!rest.length) return ok(apply(stdin ?? ''));
      if (!set.has('i')) return ok(rest.map(a => apply(readFile(ctx, a))).join(''));
      for (const a of rest) writeFile(ctx, resolve(ctx, a), apply(readFile(ctx, a)));
      return ok();
    }
    case 'compile': {
      if (!ctx.compile) throw new Error('compile no está disponible.');
      return ok(JSON.stringify(ctx.compile([...ctx.files].map(([path, content]) => ({ path, content }))), null, 2) + '\n');
    }
    case 'true': return ok();
    case 'false': return { out: '', code: 1 };
    case 'node': return runNode(runtimeCtx(ctx), args, stdin);
    case 'npm': case 'pnpm': case 'yarn': return runNpm(runtimeCtx(ctx), cmd, args);
    case 'npx': case 'bunx': return npx(args, runtimeCtx(ctx), stdin);
    case 'exit': return { out: '', code: parseInt(args[0] ?? '0', 10) || 0 };
    case 'bun': case 'python': case 'python3': case 'pip': case 'pip3': case 'git': case 'curl': case 'wget': case 'sudo': case 'bash': case 'sh': case 'apt': case 'apt-get':
      throw new Error(`${cmd}: no disponible en el MCP (no hay Linux real). node y npm sí funcionan.`);
    default: {
      // Programas de los paquetes del proyecto (tsc, prettier, eslint…), como hace npm con node_modules/.bin.
      const viaBin = await runBin(runtimeCtx(ctx), cmd ?? "", args, stdin).catch(() => null);
      if (viaBin) return viaBin;
      throw new Error(`${cmd}: comando no encontrado. Escribe help para ver los comandos.`);
    }
  }
}

function vfs(ctx: Ctx): Vfs {
  return {
    read: p => ctx.files.get(p),
    write: (p, c) => writeFile(ctx, p, c),
    remove: p => { ctx.files.delete(p); ctx.changes.written.delete(p); ctx.changes.deleted.add(p); },
    isDir: p => isDir(ctx, p),
    list: d => children(ctx, d).map(([name, dir]) => ({ name, dir })),
    mkdir: p => { if (p) ensureParents(ctx, p + '/x'); },
  };
}
function runtimeCtx(ctx: Ctx) {
  return {
    fs: vfs(ctx), cwd: ctx.cwd,
    exec: async (command: string, cwd: string) => {
      if (ctx.depth > 5) return { out: 'Demasiados scripts anidados.\n', code: 1 };
      const saved = ctx.cwd; ctx.cwd = cwd; ctx.depth++;
      try { const r = await execChain(ctx, command); return { out: r.output, code: r.code }; } finally { ctx.cwd = saved; ctx.depth--; }
    },
  };
}

export async function runShell(command: string, files: { path: string; content: string }[], folders: string[] = [], options: { cwd?: string | undefined; compile?: Ctx['compile'] } = {}): Promise<ShellResult> {
  const ctx: Ctx = { files: new Map(files.map(f => [f.path, f.content])), folders: new Set(folders), cwd: '', changes: { written: new Map(), deleted: new Set(), folders: new Set() }, compile: options.compile, depth: 0 };
  if (options.cwd) { const c = resolve(ctx, options.cwd); if (!isDir(ctx, c)) throw new Error(`${options.cwd}: no es una carpeta.`); ctx.cwd = c; }
  const { output, code } = await execChain(ctx, command);
  const clean = output.replace(/\r/g, '');
  return { output: clean.length > MAX_OUTPUT ? `… salida recortada …\n${clean.slice(-MAX_OUTPUT)}` : clean, exit_code: code, cwd: '/' + ctx.cwd, changes: ctx.changes };
}

async function execChain(ctx: Ctx, command: string): Promise<{ output: string; code: number }> {
  const tokens = tokenize(command);
  // Split into && / || / ; chains, each made of | pipelines.
  type Pipe = { stages: string[][]; redirect?: { path: string; append: boolean } };
  const chain: { pipe: Pipe; join: string }[] = [];
  let stage: string[] = []; let pipe: Pipe = { stages: [] };
  const endStage = () => { if (stage.length) pipe.stages.push(stage); else if (pipe.stages.length || pipe.redirect) throw new Error('Error de sintaxis cerca de un operador.'); stage = []; };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!isOp(t)) { stage.push(t); continue; }
    const o = op(t);
    if (o === '>' || o === '>>') { const target = tokens[++i]; if (!target || isOp(target)) throw new Error('Falta el archivo tras la redirección.'); pipe.redirect = { path: target, append: o === '>>' }; continue; }
    if (o === '|') { if (!stage.length) throw new Error('Error de sintaxis cerca de |.'); pipe.stages.push(stage); stage = []; continue; }
    endStage();
    if (pipe.stages.length) chain.push({ pipe, join: o });
    pipe = { stages: [] };
  }
  endStage();
  if (pipe.stages.length) chain.push({ pipe, join: ';' });
  let output = ''; let code = 0; let prevJoin = ';';
  for (const { pipe: p, join: j } of chain) {
    const skip = (prevJoin === '&&' && code !== 0) || (prevJoin === '||' && code === 0);
    prevJoin = j;
    if (skip) continue;
    let stdin: string | null = null;
    try {
      for (const s of p.stages) { const r = await run(ctx, s, stdin); stdin = r.out; code = r.code; }
      if (p.redirect) {
        const path = resolve(ctx, p.redirect.path);
        const prev = p.redirect.append ? ctx.files.get(path) ?? '' : '';
        writeFile(ctx, path, prev + (stdin ?? ''));
      } else output += stdin ?? '';
    } catch (error) {
      output += (error instanceof Error ? error.message : String(error)) + '\n';
      code = 1;
    }
  }
  return { output, code };
}
