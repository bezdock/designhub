import { describe, expect, it } from 'vitest';
import { codeFrom, composeFile, DEFAULT_IMAGE, envFile, formPage, manifest, newAppUrl, newSessionSecret, normalizeUrl, parseArgs } from '../src/lib';

const app = { id: 42, slug: 'designhub-review', html_url: 'https://github.com/apps/designhub-review', client_id: 'Iv1.abc', client_secret: 'shh', pem: '-----BEGIN RSA PRIVATE KEY-----\nAAA\nBBB\n-----END RSA PRIVATE KEY-----\n' };

describe('designhub host', () => {
  it('reads arguments and defaults', () => {
    expect(parseArgs([])).toMatchObject({ dir: 'designhub', port: 8787, image: DEFAULT_IMAGE, start: true, force: false });
    expect(parseArgs(['review', '--url', 'https://r.example.com', '--org=acme', '--port', '9000', '--no-start', '-y']))
      .toMatchObject({ dir: 'review', url: 'https://r.example.com', org: 'acme', port: 9000, start: false, yes: true });
    expect(() => parseArgs(['--port', 'x'])).toThrow(/port/);
    expect(() => parseArgs(['--url'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--nope'])).toThrow(/unknown option/);
    expect(() => parseArgs(['a', 'b'])).toThrow(/unexpected/);
  });

  it('accepts https addresses, and http only for localhost', () => {
    expect(normalizeUrl('review.example.com')).toBe('https://review.example.com');
    expect(normalizeUrl('https://review.example.com/')).toBe('https://review.example.com');
    expect(normalizeUrl('http://localhost:8787')).toBe('http://localhost:8787');
    expect(() => normalizeUrl('http://review.example.com')).toThrow(/https/);
    expect(() => normalizeUrl('https://example.com/designhub')).toThrow(/bare address/);
  });

  it('builds the same GitHub App as the /setup page', () => {
    const m = manifest('https://r.example.com', 'http://127.0.0.1:5000/callback');
    expect(m.callback_urls).toEqual(['https://r.example.com/api/auth/callback']);
    expect(m).toMatchObject({ setup_url: 'https://r.example.com/start', setup_on_update: true });
    expect(m.public).toBe(false);
    expect(m.default_permissions).toEqual({ contents: 'write', pull_requests: 'write', checks: 'write', metadata: 'read' });
    expect(newAppUrl('', 's1')).toBe('https://github.com/settings/apps/new?state=s1');
    expect(newAppUrl('Acme Co', 's1')).toBe('https://github.com/organizations/Acme%20Co/settings/apps/new?state=s1');
    expect(formPage('https://github.com/settings/apps/new?state=s1', { name: '"<x>' })).not.toContain('"<x>');
  });

  it('takes the code only from this setup', () => {
    expect(codeFrom('http://127.0.0.1:5000/callback?code=abc123&state=s1', 's1')).toBe('abc123');
    expect(codeFrom('http://127.0.0.1:5000/callback?code=abc123&state=other', 's1')).toBeUndefined();
    expect(codeFrom('abc123', 's1')).toBe('abc123');
    expect(codeFrom('not a code', 's1')).toBeUndefined();
  });

  it('writes .env with the key on one line and app mode on', () => {
    const env = envFile('https://r.example.com', app, 'x'.repeat(64));
    expect(env).toContain('DESIGNHUB_MODE=app');
    expect(env).toContain('GITHUB_APP_ID=42');
    expect(env).toContain('GITHUB_APP_PRIVATE_KEY=-----BEGIN RSA PRIVATE KEY-----\\nAAA\\nBBB\\n-----END RSA PRIVATE KEY-----\n');
    expect(() => envFile('https://r.example.com', { ...app, client_secret: 'a\nb' }, 's')).toThrow(/line break/);
    expect(newSessionSecret().length).toBeGreaterThanOrEqual(32);
    expect(composeFile(DEFAULT_IMAGE, 9000)).toContain('"9000:8787"');
  });
});
