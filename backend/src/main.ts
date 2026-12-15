import { ConsoleLogger, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { EnvironmentVariables } from './config/env.validation.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    // Structured JSON logs to stdout. `redact` masks these keys whenever
    // they appear in logged objects.
    logger: new ConsoleLogger({
      json: true,
      logLevels: ['log', 'warn', 'error', 'fatal'],
      redact: [
        'password',
        'passwordHash',
        'authorization',
        'cookie',
        'token',
        'secret',
      ],
    }),
  });
  configureApp(app);
  const config = app.get(ConfigService<EnvironmentVariables, true>);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Production Monitoring & Incident Intelligence API')
    .setDescription(
      'Sign in with POST /api/v1/auth/login: the browser then sends the HttpOnly access_token cookie automatically. ' +
        'Scripts can send the same JWT as `Authorization: Bearer <token>`.',
    )
    .setVersion('0.2.0')
    .addCookieAuth('access_token')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    'docs',
    app,
    () => SwaggerModule.createDocument(app, swaggerConfig),
    {
      swaggerOptions: { withCredentials: true },
    },
  );

  app.enableShutdownHooks();

  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  new Logger('Bootstrap').log('Backend started', {
    port,
    env: config.get('NODE_ENV', { infer: true }),
    registration: config.get('ALLOW_REGISTRATION', { infer: true }),
  });
}
await bootstrap();
