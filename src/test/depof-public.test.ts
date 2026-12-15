import { describe, it, expect } from 'vitest';
import mcp from '../lib/mcp';
describe('Public MCP capabilities', () => {
  it('exposes only the four public read tools, not editing or deleting', () => {
    expect(mcp.tools.map(tool => tool.name).sort()).toEqual(['get_space', 'list_files', 'list_spaces', 'read_file']);
  });
  it('marks every capability read-only', () => {
    expect(mcp.tools.every(tool => tool.annotations?.readOnlyHint === true)).toBe(true);
  });
});
