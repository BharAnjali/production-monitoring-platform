import { NodeEnv, validateEnv } from './env.validation.js';

const valid = {
  DB_HOST: 'localhost',
  DB_USERNAME: 'root',
  DB_NAME: 'production_monitoring',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('validateEnv', () => {
  it('applies defaults and converts numeric strings', () => {
    const env = validateEnv({ ...valid, PORT: '4000' });
    expect(env.PORT).toBe(4000);
    expect(env.DB_PORT).toBe(3306);
    expect(env.NODE_ENV).toBe(NodeEnv.Development);
    expect(env.CORS_ORIGINS).toBe('http://localhost:5173');
  });

  it('rejects a missing required variable', () => {
    expect(() =>
      validateEnv({ DB_HOST: 'localhost', DB_USERNAME: 'root' }),
    ).toThrow(/DB_NAME/);
  });

  it('rejects an invalid port', () => {
    expect(() => validateEnv({ ...valid, PORT: '99999' })).toThrow(/PORT/);
  });

  it('never includes secret values in the error message', () => {
    try {
      validateEnv({ ...valid, DB_PASSWORD: 'super-secret', NODE_ENV: 'bogus' });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain('super-secret');
    }
  });

  it('requires a JWT secret of at least 32 characters', () => {
    expect(() => validateEnv({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('parses ALLOW_REGISTRATION strictly ("false" stays false)', () => {
    expect(
      validateEnv({ ...valid, ALLOW_REGISTRATION: 'false' }).ALLOW_REGISTRATION,
    ).toBe(false);
    expect(
      validateEnv({ ...valid, ALLOW_REGISTRATION: 'true' }).ALLOW_REGISTRATION,
    ).toBe(true);
    expect(validateEnv(valid).ALLOW_REGISTRATION).toBe(false);
    expect(() => validateEnv({ ...valid, ALLOW_REGISTRATION: 'yes' })).toThrow(
      /ALLOW_REGISTRATION/,
    );
  });
});
