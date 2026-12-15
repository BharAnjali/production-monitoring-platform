import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { PasswordService } from './password.service.js';

const config = { get: () => 4 } as unknown as ConfigService<
  EnvironmentVariables,
  true
>;

describe('PasswordService', () => {
  const svc = new PasswordService(config);

  it('hashes with bcrypt and never stores the plaintext', async () => {
    const hash = await svc.hash('Secret-pass-1');
    expect(hash).toMatch(/^\$2[aby]\$04\$/);
    expect(hash).not.toContain('Secret-pass-1');
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await svc.hash('Secret-pass-1');
    await expect(svc.verify('Secret-pass-1', hash)).resolves.toBe(true);
    await expect(svc.verify('Secret-pass-2', hash)).resolves.toBe(false);
  });

  it('returns false (after a real comparison) when there is no hash', async () => {
    await expect(
      svc.verify('timing-equalizer-not-a-password', null),
    ).resolves.toBe(false);
    await expect(svc.verify('anything', undefined)).resolves.toBe(false);
  });
});
