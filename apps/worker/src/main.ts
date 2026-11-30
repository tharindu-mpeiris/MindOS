import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { WorkerModule } from './worker.module';

/**
 * BullMQ worker process.
 *
 * Runs as its own deployment so a slow ingestion job cannot starve the API
 * event loop. Scales on queue depth (KEDA), not CPU.
 *
 * Uses `createApplicationContext` rather than a HTTP server — this process has
 * no routes. A health probe is exposed separately by the deployment via a
 * liveness command rather than a port.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();

  // BullMQ needs a graceful stop so an in-flight job finishes rather than
  // being abandoned mid-write.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void app.close();
    });
  }

  // eslint-disable-next-line no-console
  console.log('⚙️  MindOS worker started');
}

void bootstrap();
