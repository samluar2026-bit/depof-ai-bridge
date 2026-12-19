import { defineTool, ToolError } from '@lovable.dev/mcp-js';
import { z } from 'zod';
import { getSpace, listMembers } from '../../depof.server';

const REPORTS_REST = 'https://gcvxwimitqytrracyjlt.supabase.co/rest/v1';
// Public publishable key used by Depof's existing ReportUsersDialog.
const REPORTS_KEY = 'sb_publishable_QKh21pteda4AGgpd2Y3Kkw_1gfc_1rh';

const reasons = [
  'Acoso o insultos',
  'Spam',
  'Vandalismo',
  'Suplantación de identidad',
  'Abuso de permisos',
  'Contenido inapropiado',
  'Otro',
] as const;

export default defineTool({
  name: 'reporta_un_usuario',
  title: 'Reporta un usuario',
  description: 'Envía un reporte usando el mismo flujo oficial del botón «Reportar usuarios» de Depof. Solo debe llamarse cuando el usuario haya pedido explícitamente reportar a esa persona. La IA debe elegir el motivo que mejor corresponda a lo descrito por el usuario, sin inventar hechos. El reporte se guarda de forma privada en moderation_reports con estado pending. IMPORTANTE: el sistema Guardian actual no procesa moderation_reports; Guardian solo analiza mensajes recientes del chat de colaboradores. No afirmes que Guardian revisó, confirmó o sancionó el reporte. Los nombres son identificadores locales y pueden falsificarse.',
  inputSchema: {
    space_id: z.uuid().describe('UUID del espacio público de Depof.'),
    reporter_name: z.string().trim().min(1).max(40).describe('Nombre de Depof de quien presenta el reporte.'),
    reported_name: z.string().trim().min(1).max(40).describe('Nombre exacto de la persona que se reporta.'),
    reason: z.enum(reasons).describe('Motivo que mejor coincide con lo descrito por el usuario.'),
    details: z.string().max(1500).default('').describe('Contexto breve y factual. No incluyas contraseñas ni datos privados.'),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  handler: async ({ space_id, reporter_name, reported_name, reason, details }) => {
    try {
      const space = await getSpace(space_id);
      const reporter = reporter_name.trim();
      const reported = reported_name.trim();
      if (reporter.toLocaleLowerCase('es') === reported.toLocaleLowerCase('es')) {
        throw new Error('No puedes reportarte a ti mismo.');
      }

      const members = await listMembers(space_id, 'approved');
      const eligibleUsers = [space.owner_name, ...members.map((member) => member.user_name)];
      const exists = eligibleUsers.some((name) => name.trim().toLocaleLowerCase('es') === reported.toLocaleLowerCase('es'));
      if (!exists) {
        throw new Error('La persona indicada no es el dueño ni un colaborador aprobado de ese espacio.');
      }

      const response = await fetch(`${REPORTS_REST}/moderation_reports`, {
        method: 'POST',
        headers: {
          apikey: REPORTS_KEY,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          space_id,
          reporter_name: reporter,
          reported_name: reported,
          reason,
          details: details.trim(),
        }),
      });

      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
          ? body.message
          : `La base de datos rechazó el reporte (${response.status}).`;
        throw new Error(message);
      }

      const saved = Array.isArray(body) ? body[0] : null;
      if (!saved?.id) throw new Error('Depof no confirmó que el reporte se haya guardado.');
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            submitted: true,
            report_id: saved.id,
            space_id,
            space_name: space.name,
            reporter_name: reporter,
            reported_name: reported,
            reason,
            status: saved.status ?? 'pending',
            guardian_status: 'not_connected',
            message: 'Reporte guardado en la bandeja privada de Depof. El Guardian actual no procesa esta tabla automáticamente.',
          }),
        }],
      };
    } catch (error) {
      throw new ToolError(error instanceof Error ? error.message : 'No se pudo enviar el reporte a Depof.');
    }
  },
});
