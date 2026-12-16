import { describe, expect, it } from 'vitest';
import { runShell } from '../lib/depof-bash-shell';

const files = [{ path: 'index.html', content: '<h1>Hola</h1>\n' }, { path: 'src/app.js', content: 'console.log(1)\n' }];

describe('depofbash_comande remote shell', () => {
  it('lists, pipes and greps space files', () => {
    expect(runShell('ls', files).output).toBe('index.html\nsrc/\n');
    expect(runShell('cat index.html | grep -n Hola', files).output).toBe('1:<h1>Hola</h1>\n');
  });
  it('records writes, folders and deletes for saving', () => {
    const r = runShell('mkdir -p css && echo "body{}" > css/a.css && mv src/app.js main.js', files);
    expect([...r.changes.written.keys()].sort()).toEqual(['css/a.css', 'main.js']);
    expect([...r.changes.folders]).toEqual(['css']);
    expect([...r.changes.deleted]).toEqual(['src/app.js']);
  });
  it('edits in place with sed -i', () => {
    expect(runShell("sed -i 's/Hola/Adiós/g' index.html", files).changes.written.get('index.html')).toBe('<h1>Adiós</h1>\n');
  });
  it('never leaves the space and refuses real processes', () => {
    expect(runShell('cat ../secret', files).exit_code).toBe(1);
    expect(runShell('npm install', files).output).toContain('no disponible');
  });
});
