import { Logger } from '@nestjs/common';
import type { Socket } from 'socket.io';
import type { ZodSchema } from 'zod';

const logger = new Logger('WsValidation');

/**
 * Validate a WebSocket payload against a shared zod contract.
 *
 * Gateways get none of the framework validation that controllers do — the
 * `@MessageBody()` type is an unchecked assertion, so anything the client emits
 * reaches the handler as-is. This gives gateways the same guarantee
 * `ZodValidationPipe` gives controllers.
 *
 * Returns `null` and emits `errorEvent` to the caller on failure, so handlers
 * read as:
 *
 * ```ts
 * const payload = validateWsPayload(client, agentAskSchema, raw, WS_EVENTS.AGENT_ERROR);
 * if (!payload) return;
 * ```
 */
export function validateWsPayload<T>(
  client: Socket,
  schema: ZodSchema<T>,
  raw: unknown,
  errorEvent: string,
): T | null {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;

  const issues = parsed.error.issues.map(
    (i) => `${i.path.join('.') || '(root)'}: ${i.message}`,
  );

  // Log the shape of the failure, never the payload — it may contain a
  // transcript or message content (see docs/architecture/08-security.md).
  logger.warn(`rejected ${errorEvent} payload: ${issues.join('; ')}`);

  client.emit(errorEvent, {
    message: 'Invalid payload',
    details: issues,
  });
  return null;
}
