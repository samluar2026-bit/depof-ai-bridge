// Pure helpers for agente_cambios: pick the files Depof AI sees (same limits as depof's panel)
// and validate the proposal it returns before anything is written.
import { z } from 'zod';

export const agentChangeSchema = z.object({ action: z.enum(['update', 'create']), path: z.string().min(1).max(180), content: z.string().max(20000) });
export const agentProposalSchema = z.object({
  changes: z.array(agentChangeSchema).max(8),
  publish: z.object({ domain: z.string().regex(/^[a-z0-9-]{1,40}$/) }).nullable(),
});
export type AgentProposal = z.infer<typeof agentProposalSchema>;

export function isSafeAgentPath(path: string) {
  return !!path && path.length <= 180 && !path.startsWith('/') && !path.includes('\\') && !path.split('/').some(p => !p || p === '.' || p === '..');
}

export function parseAgentAnswer(raw: string): { answer: string; proposal: AgentProposal } | null {
  try {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const value = JSON.parse(cleaned) as { answer?: unknown; changes?: unknown; publish?: unknown };
    if (typeof value.answer !== 'string') return null;
    const proposal = agentProposalSchema.safeParse({ changes: value.changes ?? [], publish: value.publish ?? null });
    if (!proposal.success || proposal.data.changes.some(c => !isSafeAgentPath(c.path))) return null;
    return { answer: value.answer, proposal: proposal.data };
  } catch { return null; }
}

// Mirrors DepofAiPanel: up to 18 files and 90 000 characters, 12 000 per file
// (70 000 for the selected file and index.html), plus a manifest of up to 300 paths.
export function pickAgentContext(files: { path: string; content: string }[], message: string, activeFilePath = '') {
  const safe = files.filter(f => isSafeAgentPath(f.path));
  const terms = message.toLowerCase().split(/[^a-z0-9áéíóúñü_.-]+/i).filter(t => t.length > 2).slice(0, 20);
  const ranked = safe.map((file, index) => {
    let score = 0;
    if (file.path === activeFilePath) score += 100000;
    if (/(^|\/)index\.html?$/i.test(file.path)) score += 50000;
    if (/(^|\/)(main|app|index)\.[a-z0-9]+$/i.test(file.path)) score += 2000;
    const lower = file.path.toLowerCase();
    for (const term of terms) { if (lower.includes(term)) score += 800; if (file.content.toLowerCase().includes(term)) score += 20; }
    return { file, index, score };
  }).sort((a, b) => b.score - a.score || a.index - b.index);
  const context: { path: string; content: string }[] = [];
  let size = 0;
  for (const { file } of ranked) {
    const max = file.path === activeFilePath || /(^|\/)index\.html?$/i.test(file.path) ? 70000 : 12000;
    if (file.content.length > max || context.length >= 18 || size + file.content.length > 90000) continue;
    context.push(file); size += file.content.length;
  }
  return { files: context, manifest: safe.map(f => f.path).slice(0, 300) };
}

export async function hashProposal(spaceId: string, proposal: AgentProposal) {
  const data = new TextEncoder().encode(JSON.stringify({ spaceId, changes: proposal.changes.map(c => [c.action, c.path, c.content]), publish: proposal.publish?.domain ?? null }));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
