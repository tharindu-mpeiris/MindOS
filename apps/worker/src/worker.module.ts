import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { QUEUES } from './queue.constants';
import { geminiClientProvider } from './gemini.provider';
import { MemoryProcessor } from './processors/memory.processor';
import { AnalyticsProcessor } from './processors/analytics.processor';
import { MaintenanceProcessor } from './processors/maintenance.processor';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
      cache: true,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        // Jobs carry transcripts and responses — never log the payload.
        redact: {
          paths: ['*.transcript', '*.response', '*.content', '*.arguments'],
          censor: '[redacted]',
        },
      },
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = new URL(
          config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
        );
        return {
          connection: {
            host: url.hostname,
            port: Number(url.port || 6379),
            password: url.password || undefined,
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
    BullModule.registerQueue(
      { name: QUEUES.MEMORY },
      { name: QUEUES.ANALYTICS },
      { name: QUEUES.MAINTENANCE },
    ),
  ],
  providers: [
    geminiClientProvider,
    MemoryProcessor,
    AnalyticsProcessor,
    MaintenanceProcessor,
  ],
})
export class WorkerModule {}
