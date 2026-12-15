import 'reflect-metadata';
import { plainToInstance, Transform } from 'class-transformer';
import {
  IsEnum,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  MinLength,
  IsOptional,
  IsString,
  Max,
  Min,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

/**
 * Every environment variable the backend reads, with its rules.
 * The app refuses to start if one is missing or invalid, so a bad
 * deployment fails at boot instead of at the first request.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  /** Comma-separated list of origins allowed to call the API. */
  @IsString()
  @IsNotEmpty()
  CORS_ORIGINS: string = 'http://localhost:5173';

  @IsString()
  @IsNotEmpty()
  DB_HOST: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  DB_PORT: number = 3306;

  @IsString()
  @IsNotEmpty()
  DB_USERNAME: string;

  // May be empty for local setups that use a password-less account.
  @IsString()
  @IsOptional()
  DB_PASSWORD: string = '';

  @IsString()
  @IsNotEmpty()
  DB_NAME: string;

  /**
   * Optional Unix socket for a MySQL server on the same machine. When set it
   * replaces DB_HOST/DB_PORT. Lets MySQL 8 caching_sha2_password work securely
   * without TLS, because the connection never leaves the machine.
   */
  @IsString()
  @IsOptional()
  DB_SOCKET_PATH?: string;

  // --- Authentication ---------------------------------------------------

  /** HS256 signing key; at least 32 characters (generate: openssl rand -base64 48). */
  @IsString()
  @MinLength(32)
  JWT_ACCESS_SECRET: string;

  @IsInt()
  @Min(60)
  @Max(3600)
  JWT_ACCESS_TTL_SECONDS: number = 900;

  @IsInt()
  @Min(1)
  @Max(90)
  REFRESH_TOKEN_TTL_DAYS: number = 7;

  /** Public self-registration (always creates DEVELOPER accounts). Off by default. */
  @Transform(({ obj, key }) => toBool((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  ALLOW_REGISTRATION: boolean = false;

  /** bcrypt cost factor. 12 in production; tests lower it for speed. */
  @IsInt()
  @Min(4)
  @Max(15)
  BCRYPT_ROUNDS: number = 12;

  /** Requests per minute per IP on login/register. */
  @IsInt()
  @Min(1)
  AUTH_THROTTLE_LIMIT: number = 5;

  /** Requests per minute per IP on every other route. */
  @IsInt()
  @Min(1)
  GLOBAL_THROTTLE_LIMIT: number = 100;

  // --- Monitoring -------------------------------------------------------

  /**
   * DANGER: allows monitoring URLs on private/internal networks (localhost,
   * 10.x, 169.254.169.254, ...). Only for a local demo; never in production.
   */
  @Transform(({ obj, key }) => toBool((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  MONITOR_ALLOW_PRIVATE_TARGETS: boolean = false;

  /** Run the scheduler in this process (false in tests and in API-only instances). */
  @Transform(({ obj, key }) => toBool((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  MONITOR_ENABLED: boolean = true;

  /** How often the scheduler looks for due services. */
  @IsInt()
  @Min(1)
  @Max(300)
  MONITOR_TICK_SECONDS: number = 10;

  /** Time between two checks of the same service. */
  @IsInt()
  @Min(10)
  @Max(86_400)
  MONITOR_INTERVAL_SECONDS: number = 60;

  /** Whole-request timeout per check, redirects included. */
  @IsInt()
  @Min(500)
  @Max(60_000)
  MONITOR_TIMEOUT_MS: number = 10_000;

  /** A successful response slower than this counts as DEGRADED. */
  @IsInt()
  @Min(50)
  @Max(60_000)
  MONITOR_DEGRADED_MS: number = 2_000;

  /** Failed checks in a row before a service is UNHEALTHY. */
  @IsInt()
  @Min(1)
  @Max(20)
  MONITOR_FAILURE_THRESHOLD: number = 3;

  /** Successful checks in a row before an UNHEALTHY service is HEALTHY again. */
  @IsInt()
  @Min(1)
  @Max(20)
  MONITOR_RECOVERY_THRESHOLD: number = 2;

  /** Checks running at the same time in one instance. */
  @IsInt()
  @Min(1)
  @Max(100)
  MONITOR_CONCURRENCY: number = 5;

  /** Maximum services claimed per tick. */
  @IsInt()
  @Min(1)
  @Max(1000)
  MONITOR_BATCH_SIZE: number = 50;

  @IsInt()
  @Min(0)
  @Max(10)
  MONITOR_MAX_REDIRECTS: number = 3;

  /** Health-check rows older than this are deleted by the retention job. */
  @IsInt()
  @Min(1)
  @Max(3650)
  HEALTH_CHECK_RETENTION_DAYS: number = 30;

  /**
   * When a service recovers and nobody has started investigating its incident
   * (still OPEN), resolve it automatically (resolution type AUTO_RECOVERY).
   * Incidents being investigated are never auto-resolved; recovery is only recorded.
   */
  @Transform(({ obj, key }) => toBool((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  INCIDENT_AUTO_RESOLVE: boolean = true;

  // --- Hosting ------------------------------------------------------------

  /** Encrypt the MySQL connection (required by hosted databases such as TiDB Cloud). */
  @Transform(({ obj, key }) => toBool((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  DB_SSL: boolean = false;

  /**
   * How many reverse proxies sit in front of the app (Express "trust proxy").
   * Needed so rate limits and audit logs see the real client IP instead of
   * the proxy's. Empty = no proxy (local development).
   */
  @IsString()
  @IsOptional()
  TRUST_PROXY?: string;

  /**
   * Comma-separated emails of public demo accounts. They can read everything
   * but every change (POST/PATCH/PUT/DELETE) is refused with 403.
   */
  @IsString()
  @IsOptional()
  DEMO_READONLY_EMAILS?: string;
}

function toBool(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value; // anything else fails @IsBoolean
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true, // "3000" -> 3000
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    // Only property names and rule messages are printed, never values,
    // so secrets such as DB_PASSWORD cannot leak into logs.
    const details = errors
      .map(
        (e) =>
          `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`,
      )
      .join('; ');
    throw new Error(`Invalid environment configuration -> ${details}`);
  }
  return validated;
}
