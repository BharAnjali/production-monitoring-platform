// Mirrors the backend rules so users get instant feedback. The backend still
// validates everything: these checks are for convenience, not security.

export function validateEmail(value) {
  const v = value.trim()
  if (!v) return 'Email is required'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'Enter a valid email address'
  return ''
}

export function validatePassword(value) {
  if (!value) return 'Password is required'
  if (value.length < 10) return 'Use at least 10 characters'
  if (value.length > 72) return 'Use at most 72 characters'
  if (!/[A-Za-z]/.test(value)) return 'Include at least one letter'
  if (!/\d/.test(value)) return 'Include at least one number'
  return ''
}

export function validateFullName(value) {
  const v = value.trim()
  if (v.length < 2) return 'Enter your full name'
  if (v.length > 100) return 'Use at most 100 characters'
  return ''
}
