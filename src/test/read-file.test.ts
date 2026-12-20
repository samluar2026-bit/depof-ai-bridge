import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  fileContent: 'contenido de prueba',
}));

vi.mock('../lib/mcp/supabase', () => ({
  supabaseAnon: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => table === 'spaces'
          ? { data: { id: '11111111-1111-4111-8111-111111111111', name: 'Prueba', owner_name: 'Sammy', domain: null, created_at: '2026-01-01T00:00:00Z' }, error: null }
          : { data: { path: 'index.html', content: state.fileContent, is_folder: false }, error: null },
      };
      return query;
    },
  }),
}));

import { readFile } from '../lib/depof.server';

describe('readFile', () => {
  beforeEach(() => {
    state.fileContent = 'contenido de prueba';
  });

  it('returns the file content', async () => {
    await expect(readFile('11111111-1111-4111-8111-111111111111', 'index.html'))
      .resolves.toMatchObject({ content: 'contenido de prueba', total_characters: 19, next_offset: null });
  });

  it('throws a clear error when the database content is null', async () => {
    state.fileContent = null as unknown as string;
    await expect(readFile('11111111-1111-4111-8111-111111111111', 'index.html'))
      .rejects.toThrow('El archivo existe, pero su contenido es null en la base de datos.');
  });

  it('keeps a genuinely empty file distinguishable from null', async () => {
    state.fileContent = '';
    await expect(readFile('11111111-1111-4111-8111-111111111111', 'index.html'))
      .resolves.toMatchObject({ content: '', total_characters: 0, next_offset: null });
  });

  it('continues reading with the requested offset', async () => {
    state.fileContent = 'a'.repeat(32005);
    await expect(readFile('11111111-1111-4111-8111-111111111111', 'index.html', 32000))
      .resolves.toMatchObject({ content: 'a'.repeat(5), offset: 32000, next_offset: null, total_characters: 32005 });
  });
});
