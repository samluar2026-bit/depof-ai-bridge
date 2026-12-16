import { z } from 'zod';
import { pathSchema } from './depof-schema';

export type DepofRole = 'owner' | 'collaborator' | 'visitor';
export type SourceFile = { path: string; content: string };
export type FileTree = { [name: string]: { file: { contents: string } } | { directory: FileTree } };

export const terminalCommandSchema = z.string().min(1, 'Escribe un comando.').max(4000, 'El comando supera el límite de 4000 caracteres.');

export function normalizeDepofName(name: string) {
  return name.trim().toLocaleLowerCase('es');
}

// This mirrors depof's display-name rules; a local name is not verified identity.
export function resolveSpaceRole(ownerName: string, approvedNames: string[], currentName: string): DepofRole {
  const current = normalizeDepofName(currentName);
  if (normalizeDepofName(ownerName) === current) return 'owner';
  if (approvedNames.some(name => normalizeDepofName(name) === current)) return 'collaborator';
  return 'visitor';
}

export function buildFileTree(files: SourceFile[]): FileTree {
  const root: FileTree = {};
  for (const source of files) {
    const path = pathSchema.parse(source.path);
    const parts = path.split('/');
    let directory = root;
    for (const part of parts.slice(0, -1)) {
      const existing = directory[part];
      if (existing && !('directory' in existing)) throw new Error(`La ruta ${path} cruza un archivo.`);
      if (!existing) directory[part] = { directory: {} };
      directory = (directory[part] as { directory: FileTree }).directory;
    }
    const filename = parts.at(-1)!;
    if (directory[filename] && 'directory' in directory[filename]) throw new Error(`La ruta ${path} también es una carpeta.`);
    directory[filename] = { file: { contents: source.content } };
  }
  return root;
}

export function compactTerminalOutput(output: string, max = 6000) {
  const clean = output.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r/g, '').trim();
  if (clean.length <= max) return clean;
  return `… salida recortada …\n${clean.slice(-max)}`;
}
