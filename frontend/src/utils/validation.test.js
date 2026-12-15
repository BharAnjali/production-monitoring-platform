import { validateEmail, validateFullName, validatePassword } from './validation'

describe('validation (mirrors backend rules)', () => {
  it.each([
    ['', 'Password is required'],
    ['Ab1', 'Use at least 10 characters'],
    ['abcdefghijk', 'Include at least one number'],
    ['12345678901', 'Include at least one letter'],
    [`a1${'x'.repeat(71)}`, 'Use at most 72 characters'],
    ['Good-pass-123', ''],
  ])('password %j -> %j', (input, expected) => {
    expect(validatePassword(input)).toBe(expected)
  })

  it('email', () => {
    expect(validateEmail('')).toBe('Email is required')
    expect(validateEmail('nope')).toBe('Enter a valid email address')
    expect(validateEmail(' a@b.co ')).toBe('')
  })

  it('full name', () => {
    expect(validateFullName(' A ')).toBe('Enter your full name')
    expect(validateFullName('Ann')).toBe('')
  })
})
