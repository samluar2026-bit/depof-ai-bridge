import { describe, it, expect } from 'vitest';
import { pathSchema } from '../lib/depof-schema';
describe('Public file path validation', () => {
  it('accepts a relative nested file path', () => expect(pathSchema.parse('assets/index.html')).toBe('assets/index.html'));
  it('rejects traversal paths', () => expect(pathSchema.safeParse('assets/../secret').success).toBe(false));
  it('rejects absolute paths', () => expect(pathSchema.safeParse('/index.html').success).toBe(false));
  it('rejects Windows absolute paths', () => expect(pathSchema.safeParse('C:\\index.html').success).toBe(false));
});
