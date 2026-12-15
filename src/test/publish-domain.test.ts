import { describe, it, expect } from 'vitest';
import { normalizePublishDomain } from '../lib/publish.server';

describe('Depof publish domain normalization', () => {
  it('matches the existing PublishDialog behavior', () => {
    expect(normalizePublishDomain('https://My-Web.com')).toBe('my-web');
  });

  it('replaces unsupported characters with hyphens', () => {
    expect(normalizePublishDomain('My Web_2026')).toBe('my-web-2026');
  });

  it('limits the domain slug to 40 characters', () => {
    expect(normalizePublishDomain('a'.repeat(50))).toBe('a'.repeat(40));
  });

  it('rejects input that normalizes to an empty slug', () => {
    expect(() => normalizePublishDomain('...')).toThrow('Indica un dominio válido para publicar la web.');
  });
});
