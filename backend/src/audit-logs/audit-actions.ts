/** Every audited action has a fixed name, so timelines and filters stay consistent. */
export enum AuditAction {
  UserRegistered = 'USER_REGISTERED',
  UserCreated = 'USER_CREATED',
  UserRoleChanged = 'USER_ROLE_CHANGED',
  UserActivated = 'USER_ACTIVATED',
  UserDeactivated = 'USER_DEACTIVATED',
  UserLogin = 'USER_LOGIN',
  UserLogout = 'USER_LOGOUT',
  RefreshTokenReuseDetected = 'REFRESH_TOKEN_REUSE_DETECTED',
}

export enum AuditEntity {
  User = 'USER',
}
