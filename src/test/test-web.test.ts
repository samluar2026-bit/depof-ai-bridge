import { describe, expect, it } from 'vitest';
import { actionProblem, decodeSession, encodeSession, totalWaitMs } from '@/lib/test-web';
import { buildPreview } from '@/lib/space-preview/preview';
import { runnerScript } from '@/lib/test-web-runner';

describe('test_web', () => {
  it('round-trips sessions and rejects tampered tokens', () => {
    const s = { v: 2 as const, space_id: '11111111-1111-4111-8111-111111111111', actions: [{ tipo: 'click' as const, objetivo: 'Pedir ☕' }, { tipo: 'esperar' as const, ms: 2000 }] };
    expect(decodeSession(encodeSession(s))).toEqual(s);
    expect(decodeSession('nope')).toBeNull();
    expect(totalWaitMs(s.actions)).toBe(2000);
  });
  it('validates required fields', () => {
    expect(actionProblem({ tipo: 'click' })).toMatch(/objetivo/);
    expect(actionProblem({ tipo: 'escribir', objetivo: 'Nombre' })).toMatch(/texto/);
    expect(actionProblem({ tipo: 'tecla', texto: 'Space' })).toBeNull();
    expect(actionProblem({ tipo: 'esperar' })).toMatch(/ms/);
  });
  it('builds React spaces with the depof preview and escapes the runner config', () => {
    const html = buildPreview([{ path: 'App.jsx', content: 'export default function App(){ return <button>Hola</button> }' }], undefined, {});
    expect(html).toContain('react');
    expect(runnerScript({ actions: [{ tipo: 'escribir', objetivo: 'x', texto: '</script><b>' }], proxy: 'p', liveTarget: false })).not.toContain('</script><b>');
  });
});
