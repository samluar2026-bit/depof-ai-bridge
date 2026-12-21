import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { loadSpaceSources, loadSpaceFolders, getSpaceRoles, applyShellChanges } from '../../depof.server';
import { compileFiles } from '../../compile.server';
import { runShell } from '../../depof-bash-shell';
import { terminalCommandSchema, compactTerminalOutput } from '../../depof-bash-model';
import { needsWebContainer, relayCommandWithCwd } from '../../bash-relay';
import { runInBrowserTerminal } from '../../bash-relay.server';

export default defineTool({
  name: 'depofbash_comande',
  title: 'Ejecutar comandos bash en un espacio',
  description: 'Shell bash de depof sobre los archivos de un espacio: ls, cd, pwd, tree, cat, head, tail, wc, grep, find, echo, touch, mkdir, rm, mv, cp, sed -i, compile, con &&, ||, ;, |, > y >>. También node, npm, npx, pnpm y yarn reales: esos comandos se ejecutan en la terminal WebContainer del espacio abierta en el navegador (https://depofmcp.lovable.app), solo para el dueño o un colaborador aprobado, y requieren que esa terminal esté abierta; límite 45 s por comando. python, pip y git no están disponibles. Los cambios se guardan en depof (las ediciones con historial de versiones). Leer está permitido a cualquiera; cambiar archivos solo al dueño del espacio o a un colaborador aprobado (user_name). Confirma con el usuario antes de borrar con rm.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de depof.'),
    command: terminalCommandSchema.describe('Comando que ejecutar en la carpeta del espacio, por ejemplo: ls -la && cat index.html'),
    user_name: z.string().min(1).max(80).describe('Nombre de depof del usuario. Para modificar archivos debe ser el dueño o un colaborador aprobado.'),
    cwd: z.string().max(1024).optional().describe('Carpeta de trabajo inicial relativa al espacio (por defecto la raíz).'),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  handler: async ({ space_id, command, user_name, cwd }) => {
    try {
      if (needsWebContainer(command)) {
        const roles = await getSpaceRoles([space_id], user_name);
        const role = roles[space_id] ?? 'visitor';
        if (role === 'visitor') throw new Error('node, npm, npx, pnpm y yarn solo pueden ejecutarlos el dueño del espacio o un colaborador aprobado.');
        const run = await runInBrowserTerminal(space_id, relayCommandWithCwd(command, cwd), cwd);
        return { content: [{ type: 'text', text: JSON.stringify({ role, ejecutado_en: 'WebContainer (terminal del navegador)', exit_code: run.exit_code, cwd: cwd ?? '', output: compactTerminalOutput(run.output), changes: { saved: run.saved, warnings: run.warnings }, note: run.warnings.length ? run.warnings.join(' ') : null }) }] };
      }
      const [files, folders, roles] = await Promise.all([loadSpaceSources(space_id), loadSpaceFolders(space_id), getSpaceRoles([space_id], user_name)]);
      const role = roles[space_id] ?? 'visitor';
      const original = new Map(files.map(f => [f.path, f.content]));
      const result = runShell(command, files, folders, { cwd, compile: compileFiles });
      const changed = [...result.changes.written].some(([p, c]) => original.get(p) !== c) || [...result.changes.deleted].some(p => original.has(p)) || result.changes.folders.size > 0;
      let saved: Awaited<ReturnType<typeof applyShellChanges>> | null = null;
      let note: string | null = null;
      if (changed) {
        if (role === 'visitor') note = 'Cambios NO guardados: solo el dueño o un colaborador aprobado puede modificar este espacio.';
        else saved = await applyShellChanges(space_id, original, result.changes);
      }
      return { content: [{ type: 'text', text: JSON.stringify({ role, exit_code: result.exit_code, cwd: result.cwd, output: result.output, changes: saved, note }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo ejecutar el comando.');
    }
  },
});
