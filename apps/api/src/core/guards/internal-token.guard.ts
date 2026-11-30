import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { Env } from '../config/env.validation';

/**
 * Guards service-to-service endpoints.
 *
 * Reuses the `INTERNAL_SERVICE_TOKEN` mechanism already used for API → AI,
 * rather than introducing a second scheme. Compared with `timingSafeEqual` so
 * the check does not leak the token through response timing.
 */
@Injectable()
export class InternalTokenGuard implements CanActivate {
  private readonly token: string;

  constructor(config: ConfigService<Env, true>) {
    this.token = config.get('INTERNAL_SERVICE_TOKEN', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const header =
      (req.headers['x-internal-token'] as string | undefined) ??
      (req.headers.authorization as string | undefined)?.replace(
        /^Bearer\s+/i,
        '',
      );

    if (!header || !safeEqual(header, this.token)) {
      throw new UnauthorizedException('Invalid internal service token');
    }
    return true;
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  // timingSafeEqual throws on length mismatch, which would itself leak length.
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
