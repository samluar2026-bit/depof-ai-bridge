import { supabaseAnon } from './mcp/supabase';
import { z } from 'zod';
import { spaceSchema, fileSchema, pathSchema } from './depof-schema';

export async function listSpaces(offset = 0) {
  const { data, error } = await supabaseAnon().from('spaces').select('id,name,owner_name,domain,created_at').order('created_at', { ascending: false }).order('id').range(offset, offset + 49);
  if (error) throw new Error('No se pudieron cargar los espacios de depof. Inténtalo de nuevo.');
  return z.array(spaceSchema).parse(data);
}
export async function getSpace(id: string) {
  z.uuid().parse(id);
  const { data, error } = await supabaseAnon().from('spaces').select('id,name,owner_name,domain,created_at').eq('id', id).maybeSingle();
  if (error || !data) throw new Error('El espacio no está disponible públicamente.');
  return spaceSchema.parse(data);
}
export async function listFiles(spaceId: string, offset = 0) {
  await getSpace(spaceId);
  const { data, error } = await supabaseAnon().from('files').select('id,space_id,path,is_folder,updated_at').eq('space_id', spaceId).order('path').range(offset, offset + 99);
  if (error) throw new Error('No se pudieron leer los archivos.');
  return z.array(fileSchema).parse(data);
}
export async function readFile(spaceId: string, path: string, offset = 0) {
  pathSchema.parse(path);
  await getSpace(spaceId);
  // Read one file at a time and return a bounded chunk.
  const { data, error } = await supabaseAnon().from('files').select('path,content,is_folder').eq('space_id', spaceId).eq('path', path).maybeSingle();
  if (error || !data) throw new Error('El archivo no está disponible públicamente.');
  if (data['is_folder']) throw new Error('Esta ruta es una carpeta. Usa list_files.');
  const content = z.string().nullable().parse(data['content']) ?? '';
  return { path, content: content.slice(offset, offset + 32000), offset, next_offset: offset + 32000 < content.length ? offset + 32000 : null, total_characters: content.length };
}
