import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
export const fetchSpaces = createServerFn({ method: 'GET' }).inputValidator(z.object({ offset: z.number().int().min(0).max(100000).default(0) })).handler(async ({ data }) => {
  const { listSpaces } = await import('./depof.server');
  try { return { spaces: await listSpaces(data.offset), error: null }; }
  catch { return { spaces: [], error: 'No se pudieron cargar los espacios de depof. Inténtalo de nuevo.' }; }
});
export const fetchFiles = createServerFn({ method: 'GET' }).inputValidator(z.object({ spaceId: z.uuid() })).handler(async ({ data }) => {
  const { listFiles } = await import('./depof.server');
  try { return { files: await listFiles(data.spaceId), error: null }; }
  catch { return { files: [], error: 'No se pudieron cargar los archivos del espacio.' }; }
});
