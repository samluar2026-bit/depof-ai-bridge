import { createHash } from 'node:crypto';
import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';

const NETLIFY_API = 'https://api.netlify.com/api/v1';

function getNetlifyToken() {
  const token = process.env['NETLIFY_ACCESS_TOKEN'];
  if (!token) {
    throw new Error('Falta configurar NETLIFY_ACCESS_TOKEN como secreto privado en Lovable. No se necesita acceso al proyecto Supabase oficial de Depof.');
  }
  return token;
}

async function netlifyRequest(path: string, token: string, init: RequestInit = {}) {
  const response = await fetch(`${NETLIFY_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
    signal: init.signal || AbortSignal.timeout(65000),
  });
  const raw = await response.text();
  let data: unknown;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error(`Netlify respondió HTTP ${response.status}: ${raw.slice(0, 500)}`); }
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'message' in data
      ? String((data as { message: unknown }).message)
      : raw.slice(0, 500) || `HTTP ${response.status}`;
    throw new Error(`Netlify API (${response.status}): ${message}`);
  }
  return data as Record<string, unknown>;
}

export default defineTool({
  name: 'publicar_con_netlify',
  title: 'Publicar con Netlify (opcional)',
  description: 'Publica un proyecto web o una aplicación de IA propia como sitio estático en Netlify, directamente desde el servidor MCP. No depende del proyecto Supabase oficial de Depof ni accede a su base de datos. Sirve para proyectos propios que integren servicios mediante sus API; NO publica las plataformas oficiales de ChatGPT, Claude, Cursor o Zapia. Actualmente despliega un único index.html autocontenido (hasta 8 MB). No incluyas claves API privadas en el HTML. Para publicar, pide confirmación explícita y un nombre de sitio. Para consultar el estado, usa los IDs devueltos por deploy. Requiere NETLIFY_ACCESS_TOKEN como secreto privado del servidor MCP.',
  inputSchema: {
    action: z.enum(['deploy', 'status']).describe('deploy: publica el HTML en Netlify. status: consulta el despliegue iniciado.'),
    site_name: z.string().trim().min(1).max(63).regex(/^[a-z0-9][a-z0-9-]*$/).optional().describe('Nombre único de sitio en Netlify, solo minúsculas, números y guiones.'),
    html: z.string().min(1).max(8 * 1024 * 1024).optional().describe('HTML completo de la aplicación propia. Debe ser autocontenido porque este despliegue sube index.html.'),
    autorizado: z.boolean().default(false).describe('Debe ser true solo después de que el usuario confirme explícitamente la publicación.'),
    site_id: z.string().min(1).max(200).optional().describe('status: site_id devuelto por deploy.'),
    deploy_id: z.string().min(1).max(200).optional().describe('status: deploy_id devuelto por deploy.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, site_name, html, autorizado, site_id, deploy_id }) => {
    try {
      const token = getNetlifyToken();

      if (action === 'status') {
        if (!site_id || !deploy_id) throw new Error('Para consultar el estado, envía site_id y deploy_id devueltos por deploy.');
        const status = await netlifyRequest(
          `/sites/${encodeURIComponent(site_id)}/deploys/${encodeURIComponent(deploy_id)}`,
          token,
        );
        return { content: [{ type: 'text', text: JSON.stringify({ id: status.id, state: status.state, url: status.ssl_url || status.deploy_ssl_url || status.url, error_message: status.error_message }) }] };
      }

      if (!autorizado) throw new Error('Publicación no autorizada. Pide confirmación al usuario y vuelve a llamar con autorizado=true.');
      if (!site_name || !html) throw new Error('Para publicar se requieren site_name y el HTML completo.');

      const site = await netlifyRequest('/sites', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: site_name }),
      });
      const createdSiteId = String(site.id || '');
      if (!createdSiteId) throw new Error('Netlify creó una respuesta sin devolver el ID del sitio.');

      const digest = createHash('sha1').update(html, 'utf8').digest('hex');
      const deploy = await netlifyRequest(`/sites/${encodeURIComponent(createdSiteId)}/deploys`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: { 'index.html': digest } }),
      });
      const createdDeployId = String(deploy.id || '');
      if (!createdDeployId) throw new Error('Netlify creó una respuesta sin devolver el ID del despliegue.');

      const required = Array.isArray(deploy.required) ? deploy.required.map(String) : [];
      if (required.includes(digest)) {
        const upload = await fetch(
          `${NETLIFY_API}/deploys/${encodeURIComponent(createdDeployId)}/files/index.html`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/octet-stream',
            },
            body: new TextEncoder().encode(html),
            signal: AbortSignal.timeout(65000),
          },
        );
        const uploadText = await upload.text();
        if (!upload.ok) throw new Error(`Netlify no aceptó index.html (HTTP ${upload.status}): ${uploadText.slice(0, 500)}`);
      }

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            site_id: createdSiteId,
            deploy_id: createdDeployId,
            state: deploy.state || 'uploading',
            url: deploy.ssl_url || deploy.deploy_ssl_url || deploy.url || site.ssl_url || site.url,
            message: 'Despliegue enviado a Netlify. Usa action=status para comprobar cuándo queda publicado.',
          }),
        }],
      };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo publicar con Netlify.');
    }
  },
});
