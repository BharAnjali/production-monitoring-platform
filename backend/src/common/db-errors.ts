import { QueryFailedError } from 'typeorm';

/** True when MySQL rejected a write because of a UNIQUE index. */
export function isDuplicateEntryError(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code ===
      'ER_DUP_ENTRY'
  );
}

/** True for InnoDB deadlocks and lock-wait timeouts: safe for the client to retry. */
export function isLockConflictError(error: unknown): boolean {
  const code =
    error instanceof QueryFailedError
      ? (error.driverError as { code?: string } | undefined)?.code
      : undefined;
  return code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT';
}
