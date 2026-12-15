import { z } from 'zod';
export const spaceSchema = z.object({ id: z.uuid(), name: z.string(), owner_name: z.string(), domain: z.string().nullable(), created_at: z.string() });
export type Space = z.infer<typeof spaceSchema>;
export const pathSchema = z.string().min(1).max(1024).refine(path => !path.startsWith('/') && !path.includes('\\') && !/^[a-zA-Z]:/.test(path) && !path.split('/').some(p => p === '..' || p === '.' || p === '') && !/[\x00-\x1f]/.test(path), 'La ruta debe ser relativa y no contener segmentos vacíos, puntos ni ..');
export const fileSchema = z.object({ id: z.uuid(), space_id: z.uuid(), path: z.string(), is_folder: z.boolean(), updated_at: z.string().nullable() });
export type FileEntry = z.infer<typeof fileSchema>;
