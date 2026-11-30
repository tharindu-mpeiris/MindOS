import { Controller, Get } from '@nestjs/common';
import { PrismaService } from './core/prisma/prisma.service';

/** Liveness/readiness probe. */
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check(): Promise<{ status: string; db: boolean; ts: string }> {
    let db = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      db = true;
    } catch {
      db = false;
    }
    return { status: db ? 'ok' : 'degraded', db, ts: new Date().toISOString() };
  }
}
