import { describe, expect, it } from 'vitest';
import { compileNextProject, scaffoldNextProject } from '../lib/depof-nextjs';
import { serovalDecode, serovalEncode } from '../lib/depof-serverfn.server';

describe('copila_nextjs', () => {
  it('crea un proyecto Next.js 12.1.6 que compila sin errores', () => {
    const files = scaffoldNextProject('Mi Café', [], 'vista_previa', null);
    const r = compileNextProject(files);
    expect(r.errors).toEqual([]);
    expect(r.is_nextjs && r.vista_previa_depof && r.listo_para_publicar).toBe(true);
    expect(r.routes).toContain('/api/hola');
  });
  it('crea un proyecto moderno que compila y conserva el HTML', () => {
    const files = scaffoldNextProject('Web', [{ path: 'index.html', content: '<h1>x</h1>' }], 'moderno', '<h1>x</h1>');
    expect(files.some(f => f.path === 'public/web-original.html')).toBe(true);
    const r = compileNextProject([{ path: 'index.html', content: '<h1>x</h1>' }, ...files]);
    expect(r.errors).toEqual([]);
    expect(r.router).toBe('app');
  });
  it('detecta errores reales', () => {
    const base = scaffoldNextProject('W', [], 'moderno', null).filter(f => f.path !== 'app/layout.tsx');
    const r = compileNextProject([...base, { path: 'app/x/page.tsx', content: "import { useState } from 'react';\nimport A from './nada';\nexport default function P(){ const [a]=useState(0); return <div>{a}</div> }" }, { path: 'app/y/page.tsx', content: 'export default function(){ return <div> }' }]);
    const text = r.errors.join('\n');
    expect(text).toContain('app/layout.tsx');
    expect(text).toContain('use client');
    expect(text).toContain('./nada');
    expect(text).toMatch(/app\/y\/page\.tsx: línea/);
    expect(r.passed).toBe(false);
  });
  it('codifica como seroval y decodifica', () => {
    const v = { s: 'a\\b "q" </script>\n\t', n: [1, null, true, false, { k: '<' }] };
    expect(serovalDecode(serovalEncode(v))).toEqual(v);
  });
});
