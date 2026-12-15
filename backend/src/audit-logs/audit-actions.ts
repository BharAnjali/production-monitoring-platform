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
  ServiceCreated = 'SERVICE_CREATED',
  ServiceUpdated = 'SERVICE_UPDATED',
  ServiceDeleted = 'SERVICE_DELETED',
  MonitoringPaused = 'MONITORING_PAUSED',
  MonitoringResumed = 'MONITORING_RESUMED',
  IncidentOpened = 'INCIDENT_OPENED',
  IncidentStatusChanged = 'INCIDENT_STATUS_CHANGED',
  IncidentSeverityChanged = 'INCIDENT_SEVERITY_CHANGED',
  IncidentResolved = 'INCIDENT_RESOLVED',
  IncidentAutoResolved = 'INCIDENT_AUTO_RESOLVED',
  RecoveryDetected = 'RECOVERY_DETECTED',
  FailureRecurred = 'FAILURE_RECURRED',
  NoteAdded = 'NOTE_ADDED',
  AlertCreated = 'ALERT_CREATED',
  AlertAcknowledged = 'ALERT_ACKNOWLEDGED',
  AlertResolved = 'ALERT_RESOLVED',
}

export enum AuditEntity {
  User = 'USER',
  Service = 'SERVICE',
  /** Incident, its alert and its notes all log here, so one query builds the timeline. */
  Incident = 'INCIDENT',
}
