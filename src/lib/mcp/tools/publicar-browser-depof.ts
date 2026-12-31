import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, getSpaceRoles } from '../../depof.server';
import { depofConfig } from '../../depof-config';
import { depofAccessToken } from '../depof-session';
import { supabaseAnon } from '../supabase';

const TITLE_MAX = 70;
const DESCRIPTION_MAX = 300;
const COLUMNS = 'id,space_id,domain,title,description,logo,is_private,publisher_id,publisher_name,created_at,updated_at';

function normalizeDomain(input: string): string | null {
  let value = input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  value = value.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[\/?#].*$/, '').replace(/\.+$/, '').replace(/[\s_]+/g, '-');
  if (!value.includes('.')) value += '.com';
  const parts = value.split('.').map((part) => part.replace(/-+/g, '-').replace(/^-|-$/g, ''));
  const tld = parts.at(-1) ?? '';
  if (!/^[a-z]{2,24}$/.test(tld)) return null;
  if (parts.slice(0, -1).some((part) => !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return null;
  const domain = parts.join('.');
  return domain.length <= 100 ? domain : null;
}

async function currentUserId(token: string): Promise<string> {
  const response = await fetch(`${depofConfig.url}/auth/v1/user`, {
    headers: { apikey: depofConfig.publishableKey, Authorization: `Bearer ${token}` },
  });
  const user = await response.json().catch(() => null) as { id?: string; message?: string } | null;
  if (!response.ok || !user?.id) throw new Error('No se pudo verificar la cuenta de Depof de esta IA.');
  return user.id;
}

export default defineTool({
  name: 'publicar_browser_depof',
  title: 'Publicar a Depof Browser',
  description: 'Publica o actualiza un espacio en Depof Browser usando la misma tabla, validación de dominio y permisos RLS que el botón oficial «Publicar a Depof Browser» de Depof. Crea la ficha del buscador de Depof Browser; no crea otro navegador ni otro sistema. Requiere confirmar explícitamente la publicación y ser dueño o colaborador aprobado. Puedes indicar dominio, título SEO, descripción SEO, logo como data URL de imagen y si será privado. action=quitar elimina la ficha y requiere confirmación.',
  inputSchema: {
    action: z.enum(['publicar', 'quitar']).default('publicar').describe('publicar crea o actualiza la ficha oficial; quitar la elimina del buscador de Depof Browser.'),
    space_id: z.uuid().describe('UUID del espacio de Depof.'),
    user_name: z.string().trim().min(1).max(80).describe('Nombre de Depof del dueño o colaborador aprobado.'),
    autorizado: z.boolean().default(false).describe('true solo después de que el usuario confirme explícitamente publicar, actualizar o quitar la ficha.'),
    dominio: z.string().trim().min(1).max(120).optional().describe('Dominio de Depof Browser, por ejemplo mi-web.com o tienda.pe. Si no tiene extensión, se añade .com.'),
    titulo: z.string().trim().min(1).max(TITLE_MAX).optional().describe('Título SEO (máximo 70 caracteres), como en el diálogo oficial.'),
    descripcion: z.string().max(DESCRIPTION_MAX).optional().describe('Descripción SEO (máximo 300 caracteres).'),
    logo_data_url: z.string().max(1800000).optional().describe('Logo opcional como data URL de imagen (por ejemplo data:image/png;base64,...).'),
    privado: z.boolean().default(false).describe('Si true, la ficha queda privada; si false, pública en el buscador Depof Browser.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ action, space_id, user_name, autorizado, dominio, titulo, descripcion, logo_data_url, privado }) => {
    try {
      if (!autorizado) throw new Error('Falta confirmación explícita: confirma con el usuario la publicación o eliminación y vuelve a llamar con autorizado=true.');
      const space = await getSpace(space_id);
      const role = (await getSpaceRoles([space_id], user_name))[space_id] ?? 'visitor';
      if (role === 'visitor') throw new Error(`«${user_name}» no es el dueño ni un colaborador aprobado de «${space.name}».`);
      const token = await depofAccessToken();
      if (!token) throw new Error('No hay una sesión de Depof disponible para esta llamada.');
      const publisherId = await currentUserId(token);
      const db = supabaseAnon(token);
      const params = new URLSearchParams({ select: COLUMNS, space_id: `eq.${space_id}` });
      const readResponse = await fetch(`${depofConfig.url}/rest/v1/depof_browser_sites?${params.toString()}`, {
        headers: { apikey: depofConfig.publishableKey, Authorization: `Bearer ${token}` },
      });
      const existingRows = await readResponse.json().catch(() => null) as Array<{ id: string; domain: string; title: string; is_private: boolean }> | null;
      if (!readResponse.ok || !Array.isArray(existingRows)) {
        throw new Error('No se pudo consultar la ficha actual de Depof Browser: ' + (existingRows && 'message' in existingRows ? String(existingRows.message) : readResponse.statusText));
      }
      const existing = existingRows[0] ?? null;

      if (action === 'quitar') {
        if (!existing) return { content: [{ type: 'text' as const, text: JSON.stringify({ estado: 'sin_publicacion', espacio: space.name, mensaje: 'Este espacio no tiene una ficha en Depof Browser.' }) }] };
        const { error } = await db.from('depof_browser_sites').delete().eq('id', existing.id);
        if (error) throw new Error('Depof Browser no pudo quitar la ficha: ' + error.message);
        return { content: [{ type: 'text' as const, text: JSON.stringify({ estado: 'eliminada', dominio: existing.domain, espacio: space.name, mensaje: 'La ficha se quitó del buscador de Depof Browser.' }) }] };
      }

      if (!dominio || !titulo?.trim()) throw new Error('Para publicar indica dominio y titulo.');
      const domain = normalizeDomain(dominio);
      if (!domain) throw new Error('Dominio no válido. Usa letras, números y guiones, con una extensión de 2 a 24 letras, por ejemplo mi-web.com o tienda.pe.');
      const title = titulo.trim().slice(0, TITLE_MAX);
      const description = (descripcion ?? '').trim().slice(0, DESCRIPTION_MAX);
      if (logo_data_url && !/^data:image\/(png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/.test(logo_data_url)) {
        throw new Error('logo_data_url debe ser una imagen PNG, JPG, WebP, GIF o AVIF en formato data URL base64.');
      }
      if (logo_data_url && logo_data_url.length > 1800000) throw new Error('El logo supera el tamaño permitido.');
      const { data: taken, error: takenError } = await db.rpc('depof_browser_domain_taken', { p_domain: domain, p_space_id: space_id });
      if (takenError) throw new Error('No se pudo comprobar si el dominio está libre: ' + takenError.message);
      if (taken === true) throw new Error(`«${domain}» ya lo tiene otra web. Prueba con otro nombre.`);
      const row = {
        space_id, domain, title, description, logo: logo_data_url ?? null, is_private: privado,
        publisher_id: publisherId, publisher_name: user_name || null,
      };
      const query = existing
        ? db.from('depof_browser_sites').update(row).eq('id', existing.id).select(COLUMNS).single()
        : db.from('depof_browser_sites').insert(row).select(COLUMNS).single();
      const { data, error } = await query;
      if (error) {
        if (/duplicate key|unique/i.test(error.message) && /domain/i.test(error.message)) throw new Error('Ese dominio ya lo tiene otra web. Prueba con otro nombre.');
        if (/row-level security|permission denied/i.test(error.message)) throw new Error('Depof no autorizó la operación. Solo el dueño o un colaborador aprobado puede publicar.');
        throw new Error('No se pudo publicar en Depof Browser: ' + error.message);
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify({
        estado: existing ? 'actualizada' : 'publicada', espacio: space.name, domain: data.domain,
        titulo: data.title, privada: data.is_private,
        mensaje: existing ? 'La ficha existente se actualizó con el sistema oficial de Depof Browser.' : 'La ficha se publicó con el sistema oficial de Depof Browser.',
      }) }] };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo publicar en Depof Browser.');
    }
  },
});
