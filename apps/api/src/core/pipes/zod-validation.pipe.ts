import { BadRequestException, PipeTransform } from '@nestjs/common';
import { ZodError, ZodSchema } from 'zod';

/**
 * Validates a handler argument against a zod schema from `@mindos/shared`.
 * Usage: `@Body(new ZodValidationPipe(createChatSchema)) dto: CreateChatInput`.
 *
 * Reusing the shared schema means the browser and the API validate against the
 * exact same contract — no drift between client and server.
 */
export class ZodValidationPipe<T> implements PipeTransform {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    try {
      return this.schema.parse(value);
    } catch (err) {
      if (err instanceof ZodError) {
        throw new BadRequestException({
          error: 'ValidationError',
          message: err.issues.map(
            (i) => `${i.path.join('.') || '(root)'}: ${i.message}`,
          ),
        });
      }
      throw err;
    }
  }
}
