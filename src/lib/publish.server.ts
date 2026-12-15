import { z } from 'zod';
import { supabaseAnon } from './mcp/supabase';
import { getSpace } from './depof.server';

// Match the domain normalization used by Depof's existing PublishDialog.
export function normalizePublishDomain(domain: string): string {
  const clean = domain.trim().toLowerCase()
    .replace(/^https?:\\/\\//, '')
    .replace(/\\.[a-z]+$/, '')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  if (!clean) throw new Error('Indica un dominio válido para publicar la web.');
  return clean;
}

export async function publishWebsite(spaceId: string, domain: string) {
  z.uuid().parse(spaceId);
  const clean = normalizePublishDomain(domain);
  await getSpace(spaceId);

  const { data, error } = await supabaseAnon()
    .from('spaces')
    .update({ domain: clean })
    .eq('id', spaceId)
    .select('id,name,domain')
    .maybeSingle();

  if (error) {
    if (error.code === '23505') throw new Error('Ese dominio ya lo usa otro espacio. Prueba otro.');
    throw new Error('No se pudo publicar la web. Inténtalo de nuevo.');
  }
  if (!data) throw new Error('El espacio no está disponible para publicar.');

  return {
    published: true,
    space_id: data.id,
    name: data.name,
    domain: data.domain,
    url: `https://depof.lovable.app/p/${data.domain}`,
  };
}
