import { describe, expect, it } from 'vitest';
import { buildTestPage, decodeSession, encodeSession, summarizePage, toqueTargetExists, validateTestWebAction } from '@/lib/test-web';

describe('test_web helpers', () => {
  it('validates structured browser actions instead of fixed text commands', () => {
    expect(validateTestWebAction({ type: 'click', selector: '#restart' })).toEqual({ type: 'click', selector: '#restart' });
    expect(validateTestWebAction({ type: 'click', text: 'Reiniciar' })).toEqual({ type: 'click', text: 'Reiniciar' });
    expect(validateTestWebAction({ type: 'click', x: 20, y: 40 })).toEqual({ type: 'click', x: 20, y: 40 });
    expect(validateTestWebAction({ type: 'fill', selector: '#name', text: 'Ana' })).toEqual({ type: 'fill', selector: '#name', text: 'Ana' });
    expect(validateTestWebAction({ type: 'type', selector: 'input', text: 'Hola' })).toEqual({ type: 'type', selector: 'input', text: 'Hola' });
    expect(validateTestWebAction({ type: 'press', key: 'Enter' })).toEqual({ type: 'press', key: 'Enter' });
    expect(validateTestWebAction({ type: 'select', selector: '#level', value: 'hard' })).toEqual({ type: 'select', selector: '#level', value: 'hard' });
    expect(validateTestWebAction({ type: 'wait', ms: 1200 })).toEqual({ type: 'wait', ms: 1200 });
    expect(validateTestWebAction({ type: 'scroll', y: 500 })).toEqual({ type: 'scroll', y: 500 });
    expect(validateTestWebAction({ type: 'inspect', selector: '#board' })).toEqual({ type: 'inspect', selector: '#board' });
    expect(validateTestWebAction({ type: 'screenshot' })).toEqual({ type: 'screenshot' });
    expect(validateTestWebAction({ type: 'eval', code: 'alert(1)' })).toBeNull();
    expect(validateTestWebAction({ type: 'wait', ms: 60001 })).toBeNull();
    expect(validateTestWebAction({ type: 'fill', selector: '', text: 'x' })).toBeNull();
  });

  it('round-trips action sessions and rejects tampered or legacy sessions', () => {
    const token = encodeSession({ v: 2, space_id: 's', actions: [{ type: 'click', selector: '#start' }, { type: 'wait', ms: 500 }] });
    expect(decodeSession(token)?.actions).toHaveLength(2);
    expect(decodeSession('nope')).toBeNull();
    const legacy = encodeSession({ v: 2, space_id: 's', actions: [{ type: 'screenshot' }] });
    expect(decodeSession(legacy)?.actions).toEqual([{ type: 'screenshot' }]);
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
