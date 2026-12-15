import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { RegisterDto } from './register.dto.js';

const errorsFor = (input: Record<string, unknown>) =>
  validateSync(plainToInstance(RegisterDto, input), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).map((e) => e.property);

const valid = { email: 'a@b.co', fullName: 'Ann', password: 'Good-pass-123' };

describe('RegisterDto', () => {
  it('accepts valid input and normalizes the email', () => {
    const dto = plainToInstance(RegisterDto, { ...valid, email: '  A@B.CO ' });
    expect(validateSync(dto)).toHaveLength(0);
    expect(dto.email).toBe('a@b.co');
  });

  it.each([
    ['short', 'Ab1'],
    ['no digit', 'abcdefghijk'],
    ['no letter', '12345678901'],
    ['too long for bcrypt', `a1${'x'.repeat(71)}`],
  ])('rejects a %s password', (_l, password) => {
    expect(errorsFor({ ...valid, password })).toContain('password');
  });

  it('rejects an unknown property such as role', () => {
    expect(errorsFor({ ...valid, role: 'ADMIN' })).toContain('role');
  });

  it('rejects a one-character name', () => {
    expect(errorsFor({ ...valid, fullName: 'A' })).toContain('fullName');
  });
});
