// codescript_colores: shows a file's code the way GitHub does.
// 🟢 green = added lines / no errors, 🔴 red = removed lines / errors, 🔵 blue = info and change blocks.
// Clients that render Markdown color the ```lang block (syntax) and the ```diff block (+ green, - red, @@ blue).

const LANGS: Record<string, string> = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx', html: 'html', htm: 'html', css: 'css', json: 'json', md: 'markdown', py: 'python', sh: 'bash', txt: 'text', svg: 'xml', xml: 'xml', yml: 'yaml', yaml: 'yaml', sql: 'sql' };
const MAX_CODE = 30_000;
const MAX_DIFF_LINES = 400;

export function languageOf(path: string) {
  return LANGS[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'text';
}

const fence = (text: string) => (text.includes('```') ? '~~~~' : '```');
const splitLines = (s: string) => { const l = s.replace(/\r/g, '').split('\n'); if (l.at(-1) === '') l.pop(); return l; };

type Op = { type: 'same' | 'add' | 'del'; line: string; a: number; b: number };

// Line diff via LCS on the changed middle; falls back to a whole replace for very large files.
export function diffLines(before: string, after: string): Op[] {
  const a = splitLines(before); const b = splitLines(after);
  let start = 0; while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length; while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const ops: Op[] = [];
  for (let i = 0; i < start; i++) ops.push({ type: 'same', line: a[i], a: i + 1, b: i + 1 });
  const ma = a.slice(start, endA); const mb = b.slice(start, endB);
  if (ma.length * mb.length > 4_000_000) {
    ma.forEach((line, i) => ops.push({ type: 'del', line, a: start + i + 1, b: 0 }));
    mb.forEach((line, i) => ops.push({ type: 'add', line, a: 0, b: start + i + 1 }));
  } else {
    const n = ma.length, m = mb.length;
    const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = ma[i] === mb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && ma[i] === mb[j]) { ops.push({ type: 'same', line: ma[i], a: start + i + 1, b: start + j + 1 }); i++; j++; }
      else if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) { ops.push({ type: 'del', line: ma[i], a: start + i + 1, b: 0 }); i++; }
      else { ops.push({ type: 'add', line: mb[j], a: 0, b: start + j + 1 }); j++; }
    }
  }
  for (let k = endA; k < a.length; k++) ops.push({ type: 'same', line: a[k], a: k + 1, b: endB + (k - endA) + 1 });
  return ops;
}

export function unifiedDiff(ops: Op[], context = 3) {
  const changed = ops.map((o, i) => (o.type === 'same' ? -1 : i)).filter(i => i >= 0);
  if (!changed.length) return { text: '', added: 0, removed: 0, truncated: false };
  const hunks: [number, number][] = [];
  for (const i of changed) {
    const s = Math.max(0, i - context), e = Math.min(ops.length - 1, i + context);
    const last = hunks.at(-1);
    if (last && s <= last[1] + 1) last[1] = Math.max(last[1], e); else hunks.push([s, e]);
  }
  const out: string[] = [];
  for (const [s, e] of hunks) {
    const slice = ops.slice(s, e + 1);
    const aStart = slice.find(o => o.a)?.a ?? 0; const bStart = slice.find(o => o.b)?.b ?? 0;
    out.push(`@@ -${aStart},${slice.filter(o => o.type !== 'add').length} +${bStart},${slice.filter(o => o.type !== 'del').length} @@`);
    for (const o of slice) out.push(`${o.type === 'add' ? '+' : o.type === 'del' ? '-' : ' '}${o.line}`);
  }
  const truncated = out.length > MAX_DIFF_LINES;
  return { text: (truncated ? out.slice(0, MAX_DIFF_LINES).concat('@@ … diff recortado … @@') : out).join('\n'), added: ops.filter(o => o.type === 'add').length, removed: ops.filter(o => o.type === 'del').length, truncated };
}

export type ColorError = { line: number | null; message: string };

export function errorsForFile(path: string, compileErrors: string[]): ColorError[] {
  return compileErrors.filter(e => e.startsWith(path + ':') || e.startsWith(path + ' <script>:')).map(e => {
    const m = /: línea (\d+): (.*)$/.exec(e);
    return m ? { line: Number(m[1]), message: m[2] } : { line: null, message: e.slice(e.indexOf(':') + 1).trim() };
  });
}

export function renderColors(input: { path: string; content: string; previous: string | null; versions: number; errors: ColorError[] | null; showCode: boolean; offset: number }) {
  const lang = languageOf(input.path);
  const lines = splitLines(input.content);
  const parts: string[] = [];
  parts.push(`🔵 **${input.path}** · ${lang} · ${lines.length} líneas · ${input.versions} versión(es) anteriores en el historial`);

  if (input.errors === null) parts.push('🔵 Este tipo de archivo no se compila (solo HTML, CSS, JS, TS, JSX y TSX).');
  else if (!input.errors.length) parts.push('🟢 **Sin errores**: la compilación de este archivo pasó.');
  else {
    parts.push(`🔴 **${input.errors.length} error(es) de compilación:**`);
    for (const e of input.errors) {
      const src = e.line ? lines[e.line - 1] : undefined;
      parts.push(`- 🔴 ${e.line ? `línea ${e.line}: ` : ''}${e.message}${src !== undefined ? `\n  \`${src.trim().slice(0, 160).replace(/`/g, "'")}\`` : ''}`);
    }
  }

  let added = 0, removed = 0;
  if (input.previous === null) parts.push('🔵 Sin versión anterior: no hay cambios que comparar.');
  else {
    const diff = unifiedDiff(diffLines(input.previous, input.content));
    added = diff.added; removed = diff.removed;
    if (!diff.text) parts.push('🔵 Igual que la versión anterior.');
    else {
      const f = fence(diff.text);
      parts.push(`🔵 **Cambios respecto a la versión anterior:** 🟢 +${added} líneas añadidas · 🔴 −${removed} líneas quitadas`);
      parts.push(`${f}diff\n${diff.text}\n${f}`);
    }
  }

  let next_offset: number | null = null;
  if (input.showCode) {
    const chunk = input.content.slice(input.offset, input.offset + MAX_CODE);
    next_offset = input.offset + MAX_CODE < input.content.length ? input.offset + MAX_CODE : null;
    const f = fence(chunk);
    parts.push(`🔵 **Código${input.offset || next_offset ? ` (caracteres ${input.offset}–${input.offset + chunk.length} de ${input.content.length})` : ''}:**`);
    parts.push(`${f}${lang}\n${chunk.replace(/\n$/, '')}\n${f}`);
    if (next_offset !== null) parts.push(`🔵 Hay más código: vuelve a llamar con offset=${next_offset}.`);
  }
  return { markdown: parts.join('\n\n'), summary: { path: input.path, language: lang, lines: lines.length, errors: input.errors?.length ?? null, added, removed, next_offset } };
}
