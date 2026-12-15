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
