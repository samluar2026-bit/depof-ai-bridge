import { describe, expect, it } from 'vitest';
import { hashProposal, parseAgentAnswer, pickAgentContext } from '@/lib/depof-agent';

describe('agente_cambios helpers', () => {
  it('parses a Depof AI proposal and rejects unsafe paths', () => {
    const ok = parseAgentAnswer(JSON.stringify({ answer: 'Hecho', changes: [{ action: 'update', path: 'index.html', content: '<h1>Hola</h1>' }], publish: null }));
    expect(ok?.proposal.changes).toHaveLength(1);
    expect(parseAgentAnswer(JSON.stringify({ answer: 'x', changes: [{ action: 'create', path: '../a', content: '' }], publish: null }))).toBeNull();
    expect(parseAgentAnswer('no json')).toBeNull();
  });
  it('keeps index.html and the active file first within limits', () => {
    const files = [{ path: 'a.css', content: 'a' }, { path: 'index.html', content: '<p>' }, { path: 'big.js', content: 'x'.repeat(20000) }];
    const ctx = pickAgentContext(files, 'cambia estilos', 'a.css');
    expect(ctx.files.map(f => f.path)).toEqual(['a.css', 'index.html']);
    expect(ctx.manifest).toHaveLength(3);
  });
  it('hash changes when the proposal changes', async () => {
    const p = { changes: [{ action: 'update' as const, path: 'index.html', content: 'a' }], publish: null };
    expect(await hashProposal('s', p)).not.toEqual(await hashProposal('s', { changes: [{ action: 'update' as const, path: 'index.html', content: 'b' }], publish: null }));
  });
});
