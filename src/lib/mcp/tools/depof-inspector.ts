import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { loadSpaceSources } from '../../depof.server';
import { compileFiles } from '../../compile.server';
import { compileNextProject, isNextProject } from '../../depof-nextjs';
import { depofInspectorApp } from '../apps/depof-inspector';

function getResponsiveOptimizations(files: { path: string; content: string }[]) {
  const htmlFiles = files.filter(f => /\\.html?$/i.test(f.path));
  const cssFiles = files.filter(f => /\\.css$/i.test(f.path));
  const allHtml = htmlFiles.map(f => f.content ?? '').join('\\n');
  const allCss = cssFiles.map(f => f.content ?? '').join('\\n');
  const optimizations: string[] = [];

  if (htmlFiles.length && !/<meta\\s+[^>]*name=["']viewport["']/i.test(allHtml)) {
    optimizations.push('Móvil y tablet: añade la etiqueta meta viewport para que el diseño use correctamente el ancho real de la pantalla.');
  }
  if (cssFiles.length && !/@media\\b/i.test(allCss)) {
    optimizations.push('Diseño adaptable: no se detectaron media queries CSS. Añade puntos de adaptación para móvil y tablet y reorganiza columnas cuando falte espacio.');
  }
  if (/\\b(?:width|min-width)\\s*:\\s*\\d{3,}px\\b/i.test(allCss)) {
    optimizations.push('Anchos rígidos: se encontraron anchos o mínimos en píxeles relativamente grandes. Sustitúyelos cuando corresponda por max-width, porcentajes, minmax() o unidades flexibles.');
  }
  if (/\\boverflow-x\\s*:\\s*(?:scroll|auto)\\b/i.test(allCss) || /\\bwhite-space\\s*:\\s*nowrap\\b/i.test(allCss)) {
    optimizations.push('Revisa el desbordamiento horizontal en pantallas pequeñas: comprueba tablas, navegación y bloques con texto que no se puedan ajustar.');
  }
  if (/<img\\b/i.test(allHtml) && !/\\bloading=["']lazy["']/i.test(allHtml)) {
    optimizations.push('Imágenes: considera loading="lazy" en imágenes que estén fuera de la primera pantalla y define width/height o aspect-ratio para reducir saltos de diseño.');
  }
  if (!optimizations.length) {
    optimizations.push('No se detectaron señales estáticas claras de falta de adaptación. Aun así, comprueba la web en anchos de móvil y tablet; este análisis no sustituye una prueba visual real.');
  }
  return optimizations;
}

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
      const errors = nextjs ? nextjs.errors : syntax.errors;
      const warnings = nextjs?.warnings ?? [];\n      const optimizaciones = getResponsiveOptimizations(files);
      const report = {
        espacio_id: space_id,
        resultado: errors.length ? 'errores_detectados' : 'sin_errores_estaticos',
        archivos_revisados: syntax.checked,
        errores_total: errors.length,
        avisos_total: warnings.length,\n        optimizaciones_responsive: optimizaciones,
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