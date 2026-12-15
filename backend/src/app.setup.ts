import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import type { EnvironmentVariables } from './config/env.validation.js';

/**
 * HTTP-level configuration shared by main.ts and the e2e tests,
 * so tests exercise exactly what production runs.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService<EnvironmentVariables, true>);

  // Behind Vercel + Render, the client IP is in X-Forwarded-For. Trusting the
  // configured number of proxy hops makes req.ip the real client (rate limits
  // and audit logs), without trusting headers a client could forge.
  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy) {
    const hops = Number(trustProxy);
    (
      app.getHttpAdapter().getInstance() as {
        set: (k: string, v: unknown) => void;
      }
    ).set('trust proxy', Number.isInteger(hops) ? hops : trustProxy);
  }

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: config
      .get('CORS_ORIGINS', { infer: true })
      .split(',')
      .map((o) => o.trim()),
    credentials: true,
  });

  // Versioned API under /api/v1; probes stay at the root for orchestrators.
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip unknown fields
      forbidNonWhitelisted: true, // ...and reject requests that send them
      transform: true, // turn query/body strings into DTO types
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
}
