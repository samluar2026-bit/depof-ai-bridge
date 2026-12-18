import { describe, expect, it } from 'vitest';
import { buildTestPage } from '@/lib/test-web';

describe('test_web React and Python preview', () => {
  it('bundles a React project with local modules and npm dependencies', () => {
    const page = buildTestPage([
      { path: 'index.html', content: '<!doctype html><html><head></head><body><div id="root"></div><script type="text/babel" src="./app.jsx"></script></body></html>' },
      { path: 'package.json', content: '{"dependencies":{"lucide-react":"^0.575.0"}}' },
      { path: 'src/main.tsx', content: "import React from 'react'; import { createRoot } from 'react-dom/client'; import App from './App'; import './styles.css'; createRoot(document.getElementById('root')!).render(<App />);" },
      { path: 'src/App.tsx', content: "import { useState } from 'react'; import { Home } from 'lucide-react'; export default function App(){ const [n] = useState(1); return <h1><Home />{n}</h1>; }" },
      { path: 'src/styles.css', content: 'h1{color:rebeccapurple}' },
    ]);

    expect(page?.html).toContain('/api/test-web/dependency/esbuild');
    expect(page?.html).toContain('/api/test-web/dependency/esbuild-wasm');
    expect(page?.html).toContain('https://esm.sh/lucide-react@0.575.0');
    expect(page?.html).toContain('depof-react-root');
    expect(page?.html).toContain('src/App.tsx');
    expect(page?.html).toContain('src/styles.css');
    expect(page?.note).toContain('esbuild-wasm');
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
