import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { loadSpaceSources } from '../../depof.server';
import { compileFiles } from '../../compile.server';
import { compileNextProject, isNextProject } from '../../depof-nextjs';
import { depofInspectorApp } from '../apps/depof-inspector';

export default defineTool({
  name: 'depof_inspector',
  title: 'Depof Inspector (errores avanzados)',
  description: 'Analiza un espacio público de Depof con el inspector avanzado. Revisa sintaxis de HTML, CSS, JavaScript, TypeScript, JSX y TSX; y, si detecta un proyecto Next.js, también comprueba estructura, package.json, imports locales, rutas y límites de publicación. Devuelve errores por archivo y línea, avisos y archivos omitidos en una tarjeta visual. Es de solo lectura: no modifica archivos. Para errores reales durante la ejecución del navegador (consola, red e interacciones), autoriza y usa también test_web.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio público de Depof que se analizará.'),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  ui: { app: depofInspectorApp },
  handler: async ({ space_id }) => {
    try {
      const files = await loadSpaceSources(space_id);
      const syntax = compileFiles(files);
      const nextjs = isNextProject(files) ? compileNextProject(files) : null;
      const errors = [...syntax.errors, ...(nextjs?.errors ?? [])];
      const warnings = nextjs?.warnings ?? [];
      const report = {
        espacio_id: space_id,
        resultado: errors.length ? 'errores_detectados' : 'sin_errores_estaticos',
        archivos_revisados: syntax.checked,
        errores_total: errors.length,
        avisos_total: warnings.length,
        syntax,
        nextjs,
        nota: 'El análisis es estático. No ejecuta la web ni confirma errores de navegador o red; usa test_web para esa comprobación.',
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(report) }],
        structuredContent: report,
      };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo analizar el espacio con Depof Inspector.');
    }
  },
});