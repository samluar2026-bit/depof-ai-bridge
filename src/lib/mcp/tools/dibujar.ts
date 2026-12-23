import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles, saveTerminalFile } from '../../depof.server';

const colorSchema = z.string().regex(/^(#[0-9a-fA-F]{3,8}|none|transparent|black|white|red|green|blue|yellow|orange|purple|gray|grey)$/i);
const pointSchema = z.number().finite().min(-4000).max(8000);
const baseShape = {
  fill: colorSchema.optional(),
  stroke: colorSchema.optional(),
  stroke_width: z.number().min(0).max(100).optional(),
  opacity: z.number().min(0).max(1).optional(),
};
const shapeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rect'), x: pointSchema, y: pointSchema, width: z.number().min(0).max(4000), height: z.number().min(0).max(4000), rx: z.number().min(0).max(200).optional(), ...baseShape }),
  z.object({ type: z.literal('circle'), cx: pointSchema, cy: pointSchema, r: z.number().min(0).max(4000), ...baseShape }),
  z.object({ type: z.literal('ellipse'), cx: pointSchema, cy: pointSchema, rx: z.number().min(0).max(4000), ry: z.number().min(0).max(4000), ...baseShape }),
  z.object({ type: z.literal('line'), x1: pointSchema, y1: pointSchema, x2: pointSchema, y2: pointSchema, ...baseShape }),
  z.object({ type: z.literal('polyline'), points: z.array(z.object({ x: pointSchema, y: pointSchema })).min(2).max(300), ...baseShape }),
  z.object({ type: z.literal('polygon'), points: z.array(z.object({ x: pointSchema, y: pointSchema })).min(3).max(300), ...baseShape }),
  z.object({ type: z.literal('path'), d: z.string().min(1).max(12000).regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE+.,\-\s]+$/), ...baseShape }),
  z.object({ type: z.literal('text'), x: pointSchema, y: pointSchema, text: z.string().min(1).max(500), font_size: z.number().min(6).max(300).optional(), font_family: z.enum(['sans-serif', 'serif', 'monospace']).optional(), font_weight: z.enum(['normal', 'bold']).optional(), ...baseShape }),
]);

type Shape = z.infer<typeof shapeSchema>;

function esc(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function attrs(shape: Shape) {
  return [
    shape.fill !== undefined ? `fill="${shape.fill}"` : 'fill="none"',
    shape.stroke !== undefined ? `stroke="${shape.stroke}"` : '',
    shape.stroke_width !== undefined ? `stroke-width="${shape.stroke_width}"` : '',
    shape.opacity !== undefined ? `opacity="${shape.opacity}"` : '',
    'stroke-linecap="round" stroke-linejoin="round"',
  ].filter(Boolean).join(' ');
}
function renderShape(shape: Shape): string {
  const a = attrs(shape);
  switch (shape.type) {
    case 'rect': return `<rect x="${shape.x}" y="${shape.y}" width="${shape.width}" height="${shape.height}" rx="${shape.rx ?? 0}" ${a}/>`;
    case 'circle': return `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" ${a}/>`;
    case 'ellipse': return `<ellipse cx="${shape.cx}" cy="${shape.cy}" rx="${shape.rx}" ry="${shape.ry}" ${a}/>`;
    case 'line': return `<line x1="${shape.x1}" y1="${shape.y1}" x2="${shape.x2}" y2="${shape.y2}" ${a}/>`;
    case 'polyline':
    case 'polygon': return `<${shape.type} points="${shape.points.map((p) => `${p.x},${p.y}`).join(' ')}" ${a}/>`;
    case 'path': return `<path d="${shape.d}" ${a}/>`;
    case 'text': return `<text x="${shape.x}" y="${shape.y}" font-size="${shape.font_size ?? 24}" font-family="${shape.font_family ?? 'sans-serif'}" font-weight="${shape.font_weight ?? 'normal'}" ${a}>${esc(shape.text)}</text>`;
  }
}

export default defineTool({
  name: 'dibujar',
  title: 'Dibujar en Depof',
  description: 'Crea un dibujo vectorial SVG dentro del espacio de Depof usando formas, líneas, trazos, polígonos y texto, y lo guarda en public/assets/. Es la herramienta de dibujo de la IA basada en el recurso gráfico del Editor de imágenes de Herramientas Pro; el resultado SVG se puede usar en la web y abrir como recurso del proyecto. Pide siempre confirmación explícita antes de guardar. En un espacio propio del usuario (user_name coincide con owner_name) basta esa confirmación. En un espacio público de otra persona exige además autorizacion_escrita con el permiso literal que el usuario recibió del propietario; no inventes ni supongas permiso. No modifica archivos de la página automáticamente: devuelve la ruta y el fragmento <img> para que, si el usuario lo pidió, se inserte por separado.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre exacto de Depof de quien solicita el dibujo.'),
    confirmacion_usuario: z.boolean().describe('Debe ser true solo después de mostrar al usuario qué dibujo se guardará y recibir su aprobación explícita.'),
    autorizacion_escrita: z.string().trim().min(10).max(500).optional().describe('Obligatoria si el espacio no pertenece a user_name: permiso literal recibido del propietario del espacio. No lo redactes ni inventes.'),
    file_name: z.string().trim().min(1).max(100).describe('Nombre del archivo sin ruta, por ejemplo ilustracion.svg.'),
    width: z.number().int().min(64).max(4000).default(1200),
    height: z.number().int().min(64).max(4000).default(800),
    background: colorSchema.default('white').describe('Color de fondo del lienzo.'),
    description: z.string().trim().max(300).optional().describe('Descripción accesible del dibujo.'),
    elements: z.array(shapeSchema).min(1).max(300).describe('Elementos vectoriales ordenados de atrás hacia delante. Usa coordenadas dentro del lienzo.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  handler: async (args) => {
    try {
      if (args.confirmacion_usuario !== true) throw new Error('No se guardó el dibujo: primero muestra una vista previa o descripción al usuario y espera su autorización explícita.');
      const space = await getSpace(args.space_id);
      const roles = await getSpaceRoles([space.id], args.user_name);
      const role = roles[space.id] ?? 'visitor';
      const propio = role === 'owner';
      if (!propio && !args.autorizacion_escrita?.trim()) {
        throw new Error(`El espacio "${space.name}" pertenece a ${space.owner_name}. Antes de dibujar, pide permiso escrito al propietario y pasa sus palabras exactas en autorizacion_escrita.`);
      }
      const safeBase = args.file_name.replace(/\.svg$/i, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'dibujo';
      const path = `public/assets/${safeBase}.svg`;
      const description = esc(args.description?.trim() || `Dibujo creado con Depof: ${safeBase}`);
      const body = args.elements.map(renderShape).join('\n  ');
      const svg = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<svg xmlns="http://www.w3.org/2000/svg" width="${args.width}" height="${args.height}" viewBox="0 0 ${args.width} ${args.height}" role="img" aria-labelledby="title desc">`,
        `  <title id="title">${description}</title>`,
        `  <desc id="desc">${description}</desc>`,
        `  <rect width="100%" height="100%" fill="${args.background}"/>`,
        `  ${body}`,
        '</svg>',
      ].join('\n');
      if (svg.length > 900000) throw new Error('El dibujo supera el límite de tamaño permitido.');
      await saveTerminalFile(space.id, path, svg);
      return { content: [{ type: 'text', text: JSON.stringify({
        saved: true, space_id: space.id, space_name: space.name, role, espacio_propio: propio,
        autorizacion_escrita: propio ? null : args.autorizacion_escrita,
        path, width: args.width, height: args.height, elements: args.elements.length,
        image_url: `/assets/${safeBase}.svg`,
        html: `<img src="/assets/${safeBase}.svg" alt="${esc(args.description?.trim() || safeBase)}" width="${args.width}" height="${args.height}">`,
        message: 'Dibujo SVG guardado en public/assets/. No se modificó ningún otro archivo.',
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo guardar el dibujo.');
    }
  },
});
