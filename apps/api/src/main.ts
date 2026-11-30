import 'reflect-metadata';
// Tracing must start before anything instrumented is imported — auto-
// instrumentation patches modules at require time, so importing AppModule
// (and through it Prisma, Express, ioredis) first would silently lose spans.
import { startTracing, stopTracing } from './core/telemetry/tracing';

startTracing();

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import express from 'express';
import { AppModule } from './app.module';
import { ensureLocalUser } from './auth/local-user';
import { AllExceptionsFilter } from './core/filters/all-exceptions.filter';

async function bootstrap(): Promise<void> {
  // bodyParser: false so we can set our own payload limit below.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));

  const webOrigins = (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim());

  app.enableCors({ origin: webOrigins, credentials: true });

  app.use(express.json({ limit: '5mb' }));

  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true }),
  );
  app.enableShutdownHooks();

  // Flush pending spans on shutdown, otherwise the last (often most
  // interesting) traces of a crashing process are lost.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void stopTracing();
    });
  }

  // Single-user mode: no login. Provision the one local user every request and
  // socket is attributed to before we start serving.
  const localUser = await ensureLocalUser();

  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(
    `🧠 MindOS API listening on http://localhost:${port}/api (auth disabled — user ${localUser.email})`,
  );
}

void bootstrap();
