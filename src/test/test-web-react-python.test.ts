import { describe, expect, it } from 'vitest';
import { buildTestPage } from '@/lib/test-web';

describe('test_web React and Python preview', () => {
  it('prepares a JSX entry for the isolated React runtime', () => {
    const page = buildTestPage([
      { path: 'index.html', content: '<!doctype html><html><head></head><body><div id="root"></div><script type="text/babel" src="./app.jsx"></script></body></html>' },
      { path: 'app.jsx', content: "import React, { useState } from 'react'; export default function App(){ const [n] = useState(1); return <h1>{n}</h1>; }" },
    ]);

    expect(page?.html).toContain('/api/test-web/dependency/react');
    expect(page?.html).toContain('/api/test-web/dependency/react-dom');
    expect(page?.html).toContain('/api/test-web/dependency/babel');
    expect(page?.html).not.toContain('unpkg.com/react@18');
    expect(page?.html).toContain('depof-react-root');
    expect(page?.html).not.toContain('data-depof-file="app.jsx"');
    expect(page?.inlined).toContain('app.jsx');
    expect(page?.note).toContain('React JSX/TSX');
  });

  it('prepares a Python entry for Pyodide execution', () => {
    const page = buildTestPage([
      { path: 'index.html', content: '<html><head></head><body><h1>Python demo</h1></body></html>' },
      { path: 'main.py', content: 'print("Hola desde Python")' },
    ]);

    expect(page?.html).toContain('pyodide/v0.27.7/full/pyodide.js');
    expect(page?.html).toContain('Hola desde Python');
    expect(page?.html).toContain('depof-python-output');
    expect(page?.inlined).toContain('main.py');
    expect(page?.note).toContain('Python mediante Pyodide');
  });
});
