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
export const fetchSpaceRoles = createServerFn({ method: 'GET' }).inputValidator(z.object({ spaceIds: z.array(z.uuid()).max(50), name: z.string().min(1).max(80) })).handler(async ({ data }) => {
  const { getSpaceRoles } = await import('./depof.server');
  try { return { roles: await getSpaceRoles(data.spaceIds, data.name), error: null }; }
  catch { return { roles: {} as Record<string, 'owner' | 'collaborator' | 'visitor'>, error: 'No se pudieron comprobar los permisos de la terminal.' }; }
});
export const fetchSpaceSources = createServerFn({ method: 'GET' }).inputValidator(z.object({ spaceId: z.uuid() })).handler(async ({ data }) => {
  const { loadSpaceSources } = await import('./depof.server');
  try { return { files: await loadSpaceSources(data.spaceId), error: null }; }
  catch { return { files: [], error: 'No se pudieron cargar los archivos para la terminal.' }; }
});
export const saveTerminalFile = createServerFn({ method: 'POST' }).inputValidator(z.object({ spaceId: z.uuid(), path: z.string().min(1).max(1024), content: z.string().max(1_000_000) })).handler(async ({ data }) => {
  const { saveTerminalFile: save } = await import('./depof.server');
  try { await save(data.spaceId, data.path, data.content); return { error: null }; }
  catch { return { error: 'No se pudo guardar un cambio de la terminal. Inténtalo de nuevo.' }; }
});
