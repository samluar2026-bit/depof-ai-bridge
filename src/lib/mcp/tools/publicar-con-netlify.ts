import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';

const SUPABASE_URL = process.env['DEPOF_NETLIFY_SUPABASE_URL'] || 'https://gcvxwimitqytrracyjlt.supabase.co';

async function callNetlifyDeploy(body: Record<string, unknown>) {
  const serviceKey = process.env['DEPOF_NETLIFY_SERVICE_ROLE_KEY'];
  if (!serviceKey) {
    throw new Error('Falta configurar DEPOF_NETLIFY_SERVICE_ROLE_KEY en el entorno del MCP. Es una credencial privada de Depof y nunca debe enviarse desde el cliente.');
  }
  const response = await fetch(`${SUPABASE_URL}/functions/v1/netlify-deploy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: serviceKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(65000),
  });
  const raw = await response.text();
  let data: unknown;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error(`Netlify/Depof respondió HTTP ${response.status}: ${raw.slice(0, 500)}`); }
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : `HTTP ${response.status}`;
    const diagnostics = data && typeof data === 'object' && 'diagnostics' in data ? JSON.stringify((data as { diagnostics: unknown }).diagnostics) : '';
    throw new Error(`No se pudo publicar en Netlify: ${detail}${diagnostics ? `\nDiagnóstico: ${diagnostics}` : ''}`);
  }
  return data;
}

export default defineTool({
  name: 'publicar_con_netlify',
  title: 'Publicar con Netlify (opcional)',
  description: 'Publica un proyecto web o una aplicación de IA propia como sitio estático en Netlify, sin reemplazar la publicación actual de Depof ni Vercel. Sirve para proyectos propios que integren servicios como ChatGPT/OpenAI, Claude o similares mediante sus API; NO publica las plataformas oficiales de ChatGPT, Claude, Cursor o Zapia, porque sus servidores y código no pertenecen al usuario. Esta integración actualmente despliega un único index.html (hasta 8 MB); el HTML debe incluir sus estilos y scripts necesarios. No incluyas claves API privadas en el HTML. Para publicar, pide confirmación explícita y un nombre de sitio. Para consultar el estado, usa los IDs devueltos por deploy.',
  inputSchema: {
    action: z.enum(['deploy', 'status']).describe('deploy: publica el HTML en Netlify. status: consulta el despliegue iniciado.'),
    site_name: z.string().trim().min(1).max(63).regex(/^[a-z0-9][a-z0-9-]*$/).optional().describe('Nombre único de sitio en Netlify, solo minúsculas, números y guiones.'),
    html: z.string().min(1).max(8 * 1024 * 1024).optional().describe('HTML completo de la aplicación propia. Debe ser autocontenido porque este despliegue sube index.html.'),
    autorizado: z.boolean().default(false).describe('Debe ser true solo después de que el usuario confirme explícitamente la publicación.'),
    site_id: z.string().min(1).max(200).optional().describe('status: siteId devuelto por deploy.'),
    deploy_id: z.string().min(1).max(200).optional().describe('status: deployId devuelto por deploy.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, site_name, html, autorizado, site_id, deploy_id }) => {
    try {
      if (action === 'status') {
        if (!site_id || !deploy_id) throw new Error('Para consultar el estado, envía site_id y deploy_id devueltos por deploy.');
        return { content: [{ type: 'text', text: JSON.stringify(await callNetlifyDeploy({ action: 'status', siteId: site_id, deployId: deploy_id })) }] };
      }
      if (!autorizado) throw new Error('Publicación no autorizada. Pide confirmación al usuario y vuelve a llamar con autorizado=true.');
      if (!site_name || !html) throw new Error('Para publicar se requieren site_name y el HTML completo.');
      const result = await callNetlifyDeploy({ action: 'deploy', siteName: site_name, html });
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo publicar con Netlify.');
    }
  },
});
