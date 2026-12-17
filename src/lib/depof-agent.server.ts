import { z } from 'zod';
import { getSpace, loadSpaceSources, editFile, createFile, getSpaceRoles } from './depof.server';
import { publishWebsite } from './publish.server';
import { agentProposalSchema, hashProposal, parseAgentAnswer, pickAgentContext, type AgentProposal } from './depof-agent';

// Same public endpoint and publishable key that depof's own Depof AI panel uses (not a secret).
const DEPOF_AI_URL = 'https://gcvxwimitqytrracyjlt.supabase.co/functions/v1/depof-ai';
const DEPOF_AI_PUBLISHABLE_KEY = 'sb_publishable_QKh21pteda4AGgpd2Y3Kkw_1gfc_1rh';

const historySchema = z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(12000) })).max(5);

export async function talkToDepofAi(spaceId: string, message: string, history: { role: 'user' | 'assistant'; content: string }[] = [], activeFilePath = '') {
  const space = await getSpace(spaceId);
  const text = message.trim();
  if (!text) throw new Error('Escribe el mensaje para Depof AI.');
  const messages = [...historySchema.parse(history), { role: 'user' as const, content: text.slice(0, 12000) }].slice(-6);
  let total = 0;
  while (messages.length > 1 && (total = messages.reduce((n, m) => n + m.content.length, 0)) > 30000) messages.shift();
  const sources = await loadSpaceSources(spaceId);
  const { files, manifest } = pickAgentContext(sources, text, activeFilePath);
  const response = await fetch(DEPOF_AI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: DEPOF_AI_PUBLISHABLE_KEY },
    body: JSON.stringify({ spaceId, spaceName: space.name, activeFilePath: manifest.includes(activeFilePath) ? activeFilePath : '', messages, files, fileManifest: manifest }),
  });
  const data = await response.json().catch(() => ({})) as { answer?: unknown; error?: unknown; credits?: unknown; provider?: unknown };
  if (!response.ok) throw new Error(typeof data.error === 'string' ? `Depof AI: ${data.error}` : `Depof AI no respondió (HTTP ${response.status}).`);
  if (typeof data.answer !== 'string' || !data.answer.trim()) throw new Error('Depof AI devolvió una respuesta vacía.');
  const parsed = parseAgentAnswer(data.answer);
  if (!parsed) throw new Error('Depof AI devolvió una respuesta que no se pudo convertir en cambios. No se aplicó nada; inténtalo de nuevo.');
  const hasProposal = parsed.proposal.changes.length > 0 || parsed.proposal.publish !== null;
  return {
    space_id: spaceId,
    space_name: space.name,
    depof_ai_answer: parsed.answer,
    credits_left: typeof data.credits === 'number' ? data.credits : null,
    provider: typeof data.provider === 'string' ? data.provider : null,
    proposal: parsed.proposal,
    proposal_hash: hasProposal ? await hashProposal(spaceId, parsed.proposal) : null,
    applied: false,
    next_step: hasProposal
      ? 'Nada se ha aplicado todavía. Muestra al usuario los archivos que Depof AI quiere cambiar (y la publicación, si la hay). Solo si el usuario lo autoriza, llama a agente_cambios con action=autorizar, el mismo proposal, proposal_hash y el user_name del dueño o de un colaborador aprobado.'
      : 'Depof AI solo respondió; no propuso cambios.',
  };
}

export async function authorizeDepofAiChanges(spaceId: string, userName: string | undefined, proposalInput: unknown, proposalHash: string | undefined, publish = true) {
  if (!userName?.trim()) throw new Error('Para autorizar cambios hace falta user_name: el nombre de depof del dueño o de un colaborador aprobado. Si el espacio no es tuyo, primero envía una solicitud con solitudades_spaces.');
  const role = (await getSpaceRoles([spaceId], userName))[spaceId] ?? 'visitor';
  if (role === 'visitor') throw new Error('Solo el dueño del espacio o un colaborador aprobado puede autorizar los cambios de Depof AI. Envía una solicitud con solitudades_spaces y espera a que el dueño la acepte.');
  const proposal: AgentProposal = agentProposalSchema.parse(proposalInput);
  if (!proposal.changes.length && !proposal.publish) throw new Error('La propuesta no tiene cambios que autorizar.');
  if (!proposalHash || proposalHash !== await hashProposal(spaceId, proposal)) throw new Error('La propuesta no coincide con la que preparó Depof AI (proposal_hash). Pásala tal cual la devolvió action=hablar.');
  const existing = new Set((await loadSpaceSources(spaceId)).map(f => f.path));
  // Same checks as depof's "Aplicar cambios": update needs an existing file, create never overwrites.
  for (const change of proposal.changes) {
    if (change.action === 'update' && !existing.has(change.path)) throw new Error(`No existe el archivo que Depof AI quiso editar: ${change.path}. No se aplicó nada.`);
    if (change.action === 'create' && existing.has(change.path)) throw new Error(`El archivo ${change.path} ya existe y no se sobrescribe. No se aplicó nada.`);
  }
  const applied: { path: string; action: string }[] = [];
  const errors: string[] = [];
  for (const change of proposal.changes) {
    try {
      if (change.action === 'update') await editFile(spaceId, change.path, change.content); else await createFile(spaceId, change.path, change.content);
      applied.push({ path: change.path, action: change.action === 'update' ? 'editado (versión anterior en el historial)' : 'creado' });
    } catch (error) { errors.push(`${change.path}: ${error instanceof Error ? error.message : 'no se pudo guardar.'}`); }
  }
  let published: unknown = null;
  if (proposal.publish && publish && !errors.length) {
    try { published = await publishWebsite(spaceId, proposal.publish.domain); } catch (error) { errors.push(`Publicación: ${error instanceof Error ? error.message : 'no se pudo publicar.'}`); }
  }
  return { space_id: spaceId, authorized_by: userName.trim(), role, applied, published, errors, applied_ok: errors.length === 0 };
}
