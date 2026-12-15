import { parse } from '@babel/parser';

export type CompileFile = { path: string; content: string };
export type CompileResult = { passed: boolean; checked: number; errors: string[]; skipped: string[] };

const SOURCE = /\.(js|jsx|ts|tsx|css|html)$/i;
const MAX_ERRORS = 100;

function lineOf(text: string, index: number) {
  return text.slice(0, index).split('\n').length;
}

function parseScript(code: string, path: string, ext: string, errors: string[], lineOffset = 0) {
  const plugins: ('jsx' | 'typescript')[] = ext === 'tsx' ? ['typescript', 'jsx'] : ext === 'ts' ? ['typescript'] : ext === 'jsx' ? ['jsx'] : [];
  try {
    const ast = parse(code, { sourceType: 'unambiguous', plugins, errorRecovery: true, sourceFilename: path });
    for (const e of (ast.errors ?? []) as { reasonCode?: string; message?: string; loc?: { line: number; column: number } }[]) {
      const line = (e.loc?.line ?? 0) + lineOffset;
      errors.push(`${path}: línea ${line}: ${(e.message ?? e.reasonCode ?? 'Error de sintaxis').replace(/\s*\(\d+:\d+\)$/, '')}`);
    }
  } catch (cause) {
    const e = cause as { message?: string; loc?: { line: number } };
    const line = (e.loc?.line ?? 0) + lineOffset;
    errors.push(`${path}: línea ${line}: ${(e.message ?? 'Error de sintaxis').replace(/\s*\(\d+:\d+\)$/, '')}`);
  }
}

// Same checks as depof's "Compilación" button, run on the server, plus inline <script> blocks in HTML.
export function compileFiles(files: CompileFile[]): CompileResult {
  const source = files.filter(f => SOURCE.test(f.path));
  const skipped = files.filter(f => !SOURCE.test(f.path)).map(f => f.path);
  const errors: string[] = [];
  if (!source.length) return { passed: false, checked: 0, errors: ['No se encontraron archivos HTML, CSS, JavaScript, TypeScript, JSX o TSX para revisar.'], skipped };
  for (const file of source) {
    const ext = file.path.split('.').pop()!.toLowerCase();
    const code = file.content ?? '';
    if (ext === 'css') {
      const opens = (code.match(/{/g) ?? []).length;
      const closes = (code.match(/}/g) ?? []).length;
      if (opens !== closes) errors.push(`${file.path}: las llaves CSS no están equilibradas (${opens} «{» y ${closes} «}»).`);
    } else if (ext === 'html') {
      if (/<script\b[^>]*>(?:(?!<\/script>).)*$/is.test(code)) errors.push(`${file.path}: hay una etiqueta <script> sin cerrar.`);
      if (/<style\b[^>]*>(?:(?!<\/style>).)*$/is.test(code)) errors.push(`${file.path}: hay una etiqueta <style> sin cerrar.`);
      for (const m of code.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const attrs = m[1] ?? '';
        if (/\bsrc\s*=/i.test(attrs)) continue;
        const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
        if (type && !['module', 'text/javascript', 'application/javascript', 'text/babel'].includes(type)) continue;
        const start = (m.index ?? 0) + m[0].indexOf('>') + 1;
        parseScript(m[2] ?? '', `${file.path} <script>`, type === 'text/babel' ? 'jsx' : 'js', errors, lineOf(code, start) - 1);
      }
    } else {
      parseScript(code, file.path, ext, errors);
    }
    if (errors.length >= MAX_ERRORS) break;
  }
  return { passed: errors.length === 0, checked: source.length, errors: errors.slice(0, MAX_ERRORS), skipped };
}
