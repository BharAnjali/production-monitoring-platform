import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from './audit-logs/audit-logs.module.js';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard.js';
import { ReadOnlyGuard } from './auth/guards/read-only.guard.js';
import { RolesGuard } from './auth/guards/roles.guard.js';
import { EnvironmentVariables, validateEnv } from './config/env.validation.js';
import { buildTypeOrmOptions } from './database/typeorm.options.js';
import { UrlSafetyModule } from './common/url-safety/url-safety.module.js';
import { AlertsModule } from './alerts/alerts.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { HealthChecksModule } from './health-checks/health-checks.module.js';
import { IncidentsModule } from './incidents/incidents.module.js';
import { HealthModule } from './health/health.module.js';
import { MonitoringModule } from './monitoring/monitoring.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { ServicesModule } from './services/services.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      cache: true,
    }),
    // forRootAsync so the options are built after ConfigModule has loaded
    // and validated .env (reading process.env directly here would be too early).
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => ({
        ...buildTypeOrmOptions({
          DB_HOST: config.get('DB_HOST', { infer: true }),
          DB_PORT: config.get('DB_PORT', { infer: true }),
          DB_USERNAME: config.get('DB_USERNAME', { infer: true }),
          DB_PASSWORD: config.get('DB_PASSWORD', { infer: true }),
          DB_NAME: config.get('DB_NAME', { infer: true }),
          DB_SOCKET_PATH: config.get('DB_SOCKET_PATH', { infer: true }),
          DB_SSL: config.get('DB_SSL', { infer: true }),
        }),
        autoLoadEntities: true, // entities registered via forFeature() in each module
        retryAttempts: 3,
        retryDelay: 2000,
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => ({
        throttlers: [
          {
            ttl: 60_000,
            limit: config.get('GLOBAL_THROTTLE_LIMIT', { infer: true }),
          },
        ],
      }),
    }),
    HealthModule,
    AuditLogsModule,
    UsersModule,
    AuthModule,
    UrlSafetyModule,
    ServicesModule,
    ScheduleModule.forRoot(),
    MonitoringModule,
    HealthChecksModule,
    IncidentsModule,
    AlertsModule,
    AnalyticsModule,
    ReportsModule,
  ],
  providers: [
    // Global guards run in this order: rate limit -> who are you -> are you allowed.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ReadOnlyGuard }, // demo accounts: GET only
  ],
})
export class AppModule {}
