import { describe, expect, it } from 'vitest';
import { buildTestPage, decodeSession, encodeSession, parseTestWebCommand, summarizePage, toqueTargetExists } from '@/lib/test-web';

describe('test_web helpers', () => {
  it('accepts only the fixed commands', () => {
    expect(parseTestWebCommand('depof toque Comprar café')).toEqual({ cmd: 'toque', target: 'Comprar café' });
    expect(parseTestWebCommand('  depof   slep 5 ')).toEqual({ cmd: 'slep', seconds: 5 });
    expect(parseTestWebCommand('depof tiempo')).toEqual({ cmd: 'tiempo' });
    expect(parseTestWebCommand('depof slep 0')).toBeNull();
    expect(parseTestWebCommand('depof slep 61')).toBeNull();
    expect(parseTestWebCommand('depof tiempo 3')).toBeNull();
    expect(parseTestWebCommand('click Comprar')).toBeNull();
    expect(parseTestWebCommand('depof toque')).toBeNull();
    expect(parseTestWebCommand('depof barra')).toEqual({ cmd: 'barra' });
    expect(parseTestWebCommand('depof barra espaciadora')).toEqual({ cmd: 'barra' });
    expect(parseTestWebCommand('depof barra fuerte')).toBeNull();
    expect(parseTestWebCommand('depof escribir "Tu nombre" Ana López')).toEqual({ cmd: 'escribir', field: 'Tu nombre', text: 'Ana López' });
    expect(parseTestWebCommand('depof escribir nombre Ana')).toBeNull();
    expect(parseTestWebCommand('depof escribir "nombre"')).toBeNull();
  });
  it('round-trips sessions and rejects tampered ones', () => {
    const token = encodeSession({ v: 1, space_id: 's', commands: [{ cmd: 'toque', target: 'Pedir ☕' }, { cmd: 'slep', seconds: 3 }] });
    expect(decodeSession(token)?.commands).toHaveLength(2);
    expect(decodeSession('nope')).toBeNull();
    const t2 = encodeSession({ v: 1, space_id: 's', commands: [{ cmd: 'escribir', field: 'email', text: 'a@b.c' }, { cmd: 'barra' }] });
    expect(decodeSession(t2)?.commands).toEqual([{ cmd: 'escribir', field: 'email', text: 'a@b.c' }, { cmd: 'barra' }]);
  });
  it('inlines space CSS and JS and summarizes the page', () => {
    const files = [
      { path: 'index.html', content: '<html><head><title>Café</title><link rel="stylesheet" href="style.css"></head><body><h1>Hola</h1><button>Pedir café</button><a href="https://example.com/menu">Menú</a><img src="https://example.com/cafe.png" alt="Taza de café"><script src="./app.js"></script></body></html>' },
      { path: 'style.css', content: 'h1{color:red}' },
      { path: 'app.js', content: 'document.body.append(Object.assign(document.createElement("button"),{textContent:"Pagar"}))' },
    ];
    const page = buildTestPage(files);
    expect(page?.inlined).toEqual(['style.css', 'app.js']);
    const summary = summarizePage(page?.html ?? '');
    expect(summary.titulo).toBe('Café');
    expect(summary.botones).toContain('Pedir café');
    expect(summary.enlaces).toContain('Menú');
    expect(summary.destinos).toContain('https://example.com/menu');
    expect(summary.encabezados).toContain('Hola');
    expect(summary.imagenes).toContain('Taza de café');
    expect(summary.recursosExternos).toContain('https://example.com/cafe.png');
    expect(toqueTargetExists('pedir café', summary, files)).toBe(true);
    expect(toqueTargetExists('Pagar', summary, files)).toBe(true);
    expect(toqueTargetExists('Borrar todo', summary, files)).toBe(false);
  });
});
