import { describe, expect, it } from 'vitest';
import { buildFileTree, compactTerminalOutput, resolveSpaceRole, terminalCommandSchema } from '../lib/depof-bash-model';

describe('depofbash_comande permissions and files', () => {
  it('allows the owner name regardless of letter case', () => {
    expect(resolveSpaceRole('Samuel', [], ' samuel ')).toBe('owner');
  });

  it('allows only an approved collaborator, not a pending or unknown name', () => {
    expect(resolveSpaceRole('Samuel', ['Ana'], 'ana')).toBe('collaborator');
    expect(resolveSpaceRole('Samuel', ['Ana'], 'Luis')).toBe('visitor');
  });

  it('mounts nested files without flattening their paths', () => {
    expect(buildFileTree([{ path: 'src/app/main.ts', content: 'export {};' }])).toEqual({ src: { directory: { app: { directory: { 'main.ts': { file: { contents: 'export {};' } } } } } } });
  });

  it('rejects commands over the shared 4000-character limit', () => {
    expect(terminalCommandSchema.safeParse('x'.repeat(4000)).success).toBe(true);
    expect(terminalCommandSchema.safeParse('x'.repeat(4001)).success).toBe(false);
  });

  it('bounds terminal output returned to the browser agent', () => {
    expect(compactTerminalOutput('x'.repeat(7000)).length).toBeLessThan(6100);
  });
});
