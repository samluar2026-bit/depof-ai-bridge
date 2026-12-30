// Límites de tamaño de archivos de Depof.
// - Archivos guardados solo en Depof (tabla `files` de cada espacio): hasta 15 GB por archivo.
// - Archivos guardados en Supabase Storage (plan Free): hasta 50 MB por archivo.
export const DEPOF_FILE_MAX_BYTES = 15 * 1024 * 1024 * 1024;
export const SUPABASE_STORAGE_FREE_MAX_BYTES = 50 * 1024 * 1024;
export const DEPOF_FILE_LIMIT_LABEL = '15 GB';
export const SUPABASE_STORAGE_LIMIT_LABEL = '50 MB';

/** Bytes reales en UTF-8 (sin crear una copia del texto completo). */
export function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) { bytes += 4; i++; }
    else bytes += 3;
  }
  return bytes;
}

export function assertDepofFileSize(content: string, path = 'El archivo') {
  if (utf8Bytes(content) > DEPOF_FILE_MAX_BYTES) throw new Error(`${path} supera el límite de ${DEPOF_FILE_LIMIT_LABEL} de Depof.`);
}

export function assertSupabaseStorageSize(bytes: number, path = 'El archivo') {
  if (bytes > SUPABASE_STORAGE_FREE_MAX_BYTES) throw new Error(`${path} supera el límite de ${SUPABASE_STORAGE_LIMIT_LABEL} de Supabase Storage (plan Free).`);
}
