import { describe, it, expect } from 'vitest';
import mcp from '../lib/mcp';

describe('Public MCP capabilities', () => {
  it('exposes the current public Depof tools, including website publishing', () => {
    expect(mcp.tools.map(tool => tool.name).sort()).toEqual([
      'abrir_cargador_de_imagen',
      'activa_depof_auth',
      'adjuntar_audio',
      'adjuntar_una_imagen',
      'agente_cambios',
      'base_depof',
      'codescript_colores',
      'compile_space',
      'copila_nextjs',
      'create_file',
      'create_space',
      'decide_member_request',
      'delete_file',
      'depofbash_comande',
      'edit_file',
      'get_space',
      'get_url_space',
      'list_files',
      'list_members',
      'list_spaces',
      'publicar_con_servidor',
      'publish_website',
      'read_file',
      'reporta_un_usuario',
      'revisar_chat_colaboradores',
      'solitudades_spaces',
      'test_web',
    ]);
  });

  it('keeps read-only annotations on read and compile tools', () => {
    const readOnlyNames = ['compile_space', 'get_space', 'list_files', 'list_members', 'list_spaces', 'read_file'];
    expect(mcp.tools.filter(tool => readOnlyNames.includes(tool.name)).every(tool => tool.annotations?.readOnlyHint === true)).toBe(true);
  });

  it('marks website publishing as a non-destructive, idempotent write', () => {
    const publishTool = mcp.tools.find(tool => tool.name === 'publish_website');
    expect(publishTool?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
  });
});
