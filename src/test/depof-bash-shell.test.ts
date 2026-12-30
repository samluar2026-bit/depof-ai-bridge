import { describe, expect, it } from 'vitest';
import { runShell } from '../lib/depof-bash-shell';

const files = [{ path: 'index.html', content: '<h1>Hola</h1>\n' }, { path: 'src/app.js', content: 'console.log(1)\n' }];

describe('depofbash_comande remote shell', () => {
  it('lists, pipes and greps space files', async () => {
    expect((await runShell('ls', files)).output).toBe('index.html\nsrc/\n');
    expect((await runShell('cat index.html | grep -n Hola', files)).output).toBe('1:<h1>Hola</h1>\n');
  });
  it('records writes, folders and deletes for saving', async () => {
    const r = await runShell('mkdir -p css && echo "body{}" > css/a.css && mv src/app.js main.js', files);
    expect([...r.changes.written.keys()].sort()).toEqual(['css/a.css', 'main.js']);
    expect([...r.changes.folders]).toEqual(['css']);
    expect([...r.changes.deleted]).toEqual(['src/app.js']);
  });
  it('edits in place with sed -i', async () => {
    expect((await runShell("sed -i 's/Hola/Adiós/g' index.html", files)).changes.written.get('index.html')).toBe('<h1>Adiós</h1>\n');
  });
  it('never leaves the space and refuses programs that do not exist', async () => {
    expect((await runShell('cat ../secret', files)).exit_code).toBe(1);
    expect((await runShell('python app.py', files)).output).toContain('no disponible');
  });
});

describe('built-in node', () => {
  const proj = [
    { path: 'app/package.json', content: '{"name":"app","version":"1.0.0","scripts":{"start":"node index.js","hola":"node -e \\"console.log(42)\\""}}' },
    { path: 'app/index.js', content: "const fs = require('fs');\nconst path = require('path');\nconst { suma } = require('./lib/math');\nfs.writeFileSync(path.join(__dirname, 'out.txt'), String(suma(2, 3)));\nconsole.log('suma', suma(2, 3), { a: [1, 'x'] }, process.argv.slice(2));\n" },
    { path: 'app/lib/math.js', content: 'exports.suma = (a, b) => a + b;\n' },
    { path: 'app/esm.mjs', content: "import { readFileSync } from 'node:fs';\nimport def, { doble } from './util.mjs';\nconsole.log(def, doble(4), readFileSync('package.json', 'utf8').length > 0);\nawait new Promise(r => setTimeout(r, 20));\nconsole.log('after timer');\n" },
    { path: 'app/util.mjs', content: "export const doble = n => n * 2;\nexport default 'def';\n" },
  ];
  it('versions and eval', async () => {
    expect((await runShell('node -v', files)).output).toMatch(/^v20\./);
    expect((await runShell('node -p "[1,2,3].map(x => x * 2)"', files)).output).toBe('[ 2, 4, 6 ]\n');
    expect((await runShell('node -e "console.log(\'hola\')"', files)).output).toBe('hola\n');
  });
  it('runs CommonJS files with fs, path and local requires, saving written files', async () => {
    const r = await runShell('cd app && node index.js uno', proj);
    expect(r.output).toBe("suma 5 { a: [ 1, 'x' ] } [ 'uno' ]\n");
    expect(r.changes.written.get('app/out.txt')).toBe('5');
  });
  it('runs ES modules with timers', async () => {
    const r = await runShell('node esm.mjs', proj, [], { cwd: 'app' });
    expect(r.output).toBe('def 8 true\nafter timer\n');
  });
  it('reports errors and process.exit codes', async () => {
    const e = await runShell('node -e "throw new TypeError(\'mal\')"', files);
    expect(e.exit_code).toBe(1);
    expect(e.output).toContain('TypeError: mal');
    expect((await runShell('node -e "process.exit(3)" || echo fallo', files)).output).toBe('fallo\n');
    expect((await runShell('node nada.js', files)).output).toContain('Cannot find module');
  });
  it('npm run uses package.json scripts', async () => {
    expect((await runShell('npm run hola', proj, [], { cwd: 'app' })).output).toContain('42\n');
    expect((await runShell('npm start', proj, [], { cwd: 'app' })).output).toContain('suma 5');
    expect((await runShell('npm -v && npm init -y', files)).changes.written.has('package.json')).toBe(true);
  });
});

describe('npx integrado', () => {
  it('explica qué programas necesitan node completo y pide un paquete', async () => {
    expect((await runShell('npx vite', files)).output).toContain('necesita node completo');
    expect((await runShell('npx create-vite app', files)).exit_code).toBe(1);
    expect((await runShell('npx', files)).output).toContain('Uso: npx');
  });
});
