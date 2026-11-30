import { HttpStatus } from '@nestjs/common';
import { DomainError } from '../../../core/errors/domain-error';

/**
 * Typed domain errors. The global exception filter maps these to HTTP; use
 * cases never throw bare `Error`.
 */
export abstract class AgentDomainError extends DomainError {}

export class TurnNotFoundError extends AgentDomainError {
  readonly code = 'TURN_NOT_FOUND';
  readonly status = HttpStatus.NOT_FOUND;
  constructor(turnId: string) {
    super('Turn not found', { turnId });
  }
}

export class TurnDeadlineExceededError extends AgentDomainError {
  readonly code = 'TURN_DEADLINE_EXCEEDED';
  readonly status = HttpStatus.GATEWAY_TIMEOUT;
  constructor(turnId: string, budgetMs: number) {
    super(`Turn exceeded its ${budgetMs}ms budget`, { turnId, budgetMs });
  }
}

export class TurnCancelledError extends AgentDomainError {
  readonly code = 'TURN_CANCELLED';
  readonly status = HttpStatus.OK; // barge-in is normal, not a failure
  constructor(turnId: string) {
    super('Turn cancelled', { turnId });
  }
}

export class MaxIterationsExceededError extends AgentDomainError {
  readonly code = 'MAX_ITERATIONS_EXCEEDED';
  readonly status = HttpStatus.UNPROCESSABLE_ENTITY;
  constructor(turnId: string, max: number) {
    super(`Turn exceeded ${max} reasoning iterations`, { turnId, max });
  }
}

export class PromptNotFoundError extends AgentDomainError {
  readonly code = 'PROMPT_NOT_FOUND';
  readonly status = HttpStatus.INTERNAL_SERVER_ERROR;
  constructor(promptId: string, version: number) {
    super(`No prompt template ${promptId}@v${version}`, { promptId, version });
  }
}

export class HandoffLoopError extends AgentDomainError {
  readonly code = 'HANDOFF_LOOP';
  readonly status = HttpStatus.UNPROCESSABLE_ENTITY;
  constructor(turnId: string, max: number) {
    super(`Exceeded ${max} handoffs in a single turn`, { turnId, max });
  }
}
