import { describe, expect, it } from 'vitest';
import { needsWebContainer, relayCommandWithCwd } from '../lib/bash-relay';

describe('depofbash_comande puente a WebContainer', () => {
  it('detecta node y npm en cualquier tramo del comando', () => {
    expect(needsWebContainer('npm install')).toBe(true);
    expect(needsWebContainer('ls && node index.js')).toBe(true);
    expect(needsWebContainer('NODE_ENV=production npm run build')).toBe(true);
    expect(needsWebContainer('cat package.json | npx prettier --stdin-filepath a.json')).toBe(true);
  });
  it('deja en el shell del servidor los comandos que no necesitan procesos', () => {
    expect(needsWebContainer('ls -la && cat index.html')).toBe(false);
    expect(needsWebContainer('echo "npm install" > notas.txt')).toBe(false);
    expect(needsWebContainer('grep -r node src')).toBe(false);
  });
  it('mantiene la carpeta de trabajo dentro del espacio', () => {
    expect(relayCommandWithCwd('npm i', 'app')).toBe("cd 'app' && npm i");
    expect(relayCommandWithCwd('npm i')).toBe('npm i');
    expect(() => relayCommandWithCwd('npm i', '../x')).toThrow();
    expect(() => relayCommandWithCwd('npm i', "a'; rm -rf /")).toThrow();
  });
});
