import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { TelemetryModule } from './telemetry/telemetry.module';
import { QueueModule } from './queue/queue.module';
import { validateEnv } from './config/env.validation';
import { LOG_REDACT_PATHS } from './logging/redact';

/**
 * Cross-cutting infrastructure: config, structured logging, Prisma, Redis.
 * Imported once by AppModule; providers are global so features inject freely.
 */
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Load the monorepo root .env (cwd is apps/api at runtime). In containers
      // the file is absent and real env vars are used — missing files are ok.
      envFilePath: ['../../.env', '.env'],
      validate: validateEnv,
      cache: true,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        transport:
          process.env.NODE_ENV === 'production'
            ? undefined
            : { target: 'pino-pretty', options: { singleLine: true } },
        // Credentials AND user content. See core/logging/redact.ts.
        redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' },
      },
    }),
    TelemetryModule,
    PrismaModule,
    RedisModule,
    QueueModule,
  ],
  exports: [
    ConfigModule,
    TelemetryModule,
    PrismaModule,
    RedisModule,
    QueueModule,
  ],
})
export class CoreModule {}
