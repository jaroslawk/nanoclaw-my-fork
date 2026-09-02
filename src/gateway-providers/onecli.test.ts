import { describe, expect, it, vi } from 'vitest';

vi.mock('../log.js', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() },
}));
vi.mock('../config.js', () => ({ ONECLI_URL: 'http://localhost:1', ONECLI_API_KEY: 'unused' }));

const readEnvFileMock = vi.hoisted(() => vi.fn(() => ({}) as Record<string, string>));
vi.mock('../env.js', () => ({ readEnvFile: readEnvFileMock }));

import { applyAnthropicOauthMode, contributionFromArgs } from './onecli.js';

describe('contributionFromArgs', () => {
  it('types the closed grammar the SDK emits: -e pairs and ro mounts', () => {
    const contribution = contributionFromArgs(
      [
        '-e',
        'HTTPS_PROXY=http://host.docker.internal:15001',
        '-e',
        'SSL_CERT_FILE=/tmp/onecli-combined-ca.pem',
        '-v',
        '/tmp/onecli/ca.pem:/usr/local/share/ca.pem:ro',
        '-v',
        '/tmp/onecli/stub.json:/workspace/.config/creds.json:ro',
      ],
      'g1',
    );

    expect(contribution.env).toEqual({
      HTTPS_PROXY: 'http://host.docker.internal:15001',
      SSL_CERT_FILE: '/tmp/onecli-combined-ca.pem',
    });
    expect(contribution.mounts).toEqual([
      {
        class: 'allowlisted-extra',
        hostPath: '/tmp/onecli/ca.pem',
        containerPath: '/usr/local/share/ca.pem',
        mode: 'ro',
        groupScope: 'g1',
      },
      {
        class: 'allowlisted-extra',
        hostPath: '/tmp/onecli/stub.json',
        containerPath: '/workspace/.config/creds.json',
        mode: 'ro',
        groupScope: 'g1',
      },
    ]);
  });

  it('refuses argv outside the grammar — nothing rides raw around the spec again', () => {
    // Grammar drift in the SDK must break the spawn loudly, not smuggle flags.
    expect(() => contributionFromArgs(['--network', 'something'], 'g1')).toThrow(/cannot type/);
    expect(() => contributionFromArgs(['-v', '/odd'], 'g1')).toThrow(/cannot type/);
    expect(() => contributionFromArgs(['-v', 'h:c:rw:extra'], 'g1')).toThrow(/cannot type/);
  });
});

describe('applyAnthropicOauthMode', () => {
  const gatewayEnv = { HTTPS_PROXY: 'http://host.docker.internal:15001', ANTHROPIC_API_KEY: 'placeholder' };

  it('swaps the gateway x-api-key placeholder for a bearer placeholder in oauth mode', () => {
    readEnvFileMock.mockReturnValue({ ANTHROPIC_AUTH_MODE: 'oauth' });
    const out = applyAnthropicOauthMode({ env: { ...gatewayEnv }, mounts: [] });
    // x-api-key must not be sent at all: Anthropic rejects it outright when the
    // stored credential is an OAuth subscription token.
    expect(out.env).not.toHaveProperty('ANTHROPIC_API_KEY');
    expect(out.env?.ANTHROPIC_AUTH_TOKEN).toBe('placeholder');
    expect(out.env?.HTTPS_PROXY).toBe('http://host.docker.internal:15001');
  });

  it('leaves the contribution untouched when oauth mode is off', () => {
    readEnvFileMock.mockReturnValue({});
    const out = applyAnthropicOauthMode({ env: { ...gatewayEnv }, mounts: [] });
    expect(out.env?.ANTHROPIC_API_KEY).toBe('placeholder');
    expect(out.env).not.toHaveProperty('ANTHROPIC_AUTH_TOKEN');
  });

  it('is a no-op when the gateway injected no api key', () => {
    readEnvFileMock.mockReturnValue({ ANTHROPIC_AUTH_MODE: 'oauth' });
    const out = applyAnthropicOauthMode({ env: { HTTPS_PROXY: 'p' }, mounts: [] });
    expect(out.env).toEqual({ HTTPS_PROXY: 'p' });
  });
});
