import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { loadSpaceSources } from '../../depof.server';
import { compileFiles } from '../../compile.server';
import { compileNextProject, isNextProject } from '../../depof-nextjs';
import { depofInspectorApp } from '../apps/depof-inspector';

function getResponsiveOptimizations(files: { path: string; content: string }[]) {
  const htmlFiles = files.filter(f => /\.html?$/i.test(f.path));
  const cssFiles = files.filter(f => /\.css$/i.test(f.path));
  const componentFiles = files.filter(f => /\.(?:jsx|tsx|vue|svelte)$/i.test(f.path));
  const allHtml = htmlFiles.map(f => f.content ?? '').join('\n');
  const allCss = cssFiles.map(f => f.content ?? '').join('\n');
  const allComponents = componentFiles.map(f => f.content ?? '').join('\n');
  const allSource = [allHtml, allCss, allComponents].join('\n');
  const optimizations: string[] = [];

  if (htmlFiles.length && !/<meta\s+[^>]*name=["']viewport["']/i.test(allHtml)) {
    optimizations.push('Móvil y tablet: añade <meta name="viewport" content="width=device-width, initial-scale=1"> en el head del HTML para usar el ancho real del dispositivo.');
  }

  const hasCssBreakpoints = /@media\b/i.test(allCss);
  const hasUtilityBreakpoints = /\b(?:sm|md|lg|xl|2xl):[\w-[\]/.%#-]+/i.test(allComponents);
  if ((cssFiles.length || componentFiles.length) && !hasCssBreakpoints && !hasUtilityBreakpoints) {
    optimizations.push('Diseño adaptable: no se detectaron media queries CSS ni clases responsive habituales. Define puntos de adaptación para móvil y tablet y reorganiza columnas cuando falte espacio.');
  }

  if (/\b(?:width|min-width)\s*:\s*\d{3,}px\b/i.test(allCss) || /\b(?:w|min-w)-\[\d{3,}px\]/i.test(allComponents)) {
    optimizations.push('Anchos rígidos: se detectaron medidas fijas grandes. Revisa si pueden sustituirse por max-width, porcentajes, minmax(), clamp() o unidades flexibles.');
  }

  if (/\boverflow-x\s*:\s*(?:scroll|auto)\b/i.test(allCss) || /\bwhite-space\s*:\s*nowrap\b/i.test(allCss) || /\boverflow-x-(?:auto|scroll)\b/i.test(allComponents)) {
    optimizations.push('Desbordamiento horizontal: comprueba tablas, navegación y bloques de texto en pantallas estrechas; permite ajustar o desplazar solo el contenedor que lo necesite.');
  }

  if (/\bposition\s*:\s*fixed\b/i.test(allCss) && !/@media\b/i.test(allCss)) {
    optimizations.push('Elementos fijos: revisa menús, barras y paneles con position: fixed para evitar que ocupen demasiado espacio o tapen contenido en móvil.');
  }

  if (/<img\b/i.test(allHtml) && !/\bloading=["']lazy["']/i.test(allHtml)) {
    optimizations.push('Imágenes: considera loading="lazy" para imágenes fuera de la primera pantalla y define width/height o aspect-ratio para reducir saltos de diseño.');
  }

  if (/<img\b/i.test(allHtml) && !/\b(?:width|height)=["']\d+["']/i.test(allHtml) && !/\baspect-ratio\s*:/i.test(allCss)) {
    optimizations.push('Dimensiones de imágenes: no se encontraron dimensiones HTML ni aspect-ratio CSS claros. Define la proporción para reservar espacio mientras cargan.');
  }

  if (!optimizations.length) {
    optimizations.push('No se detectaron señales estáticas claras de falta de adaptación. Comprueba visualmente la web en anchos de móvil y tablet; este análisis no sustituye una prueba real.');
  }

  return optimizations;
}

export default defineTool({
  name: 'depof_inspector',
  title: 'Depof Inspector (errores avanzados)',
  description: 'Analiza un espacio público de Depof. Revisa sintaxis de HTML, CSS, JavaScript, TypeScript, JSX y TSX; y, si detecta un proyecto Next.js, comprueba estructura, package.json, imports locales, rutas y límites de publicación. También ofrece recomendaciones estáticas de adaptación y rendimiento visual para móviles y tablets, incluyendo viewport, breakpoints, anchos rígidos, desbordamiento e imágenes. Devuelve errores por archivo y línea, avisos, optimizaciones y archivos omitidos en una tarjeta visual. Es de solo lectura: no modifica archivos ni aplica automáticamente las recomendaciones. El análisis responsive es heurístico y no sustituye pruebas visuales reales. Para errores durante la ejecución del navegador (consola, red e interacciones), autoriza y usa también test_web.',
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
      const warnings = nextjs?.warnings ?? [];
      const optimizaciones = getResponsiveOptimizations(files);
      const report = {
        espacio_id: space_id,
        resultado: errors.length ? 'errores_detectados' : 'sin_errores_estaticos',
        archivos_revisados: syntax.checked,
        errores_total: errors.length,
        avisos_total: warnings.length,
        optimizaciones_responsive: optimizaciones,
        syntax,
        nextjs,
        nota: 'El análisis es estático. Las optimizaciones son recomendaciones heurísticas, no cambios aplicados. No ejecuta la web ni confirma errores de navegador o red; usa test_web para esa comprobación.',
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
