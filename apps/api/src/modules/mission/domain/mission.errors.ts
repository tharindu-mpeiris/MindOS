import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

/** Domain-level errors mapped to HTTP by Nest's exception layer. */
export class MissionNotFoundError extends NotFoundException {
  constructor(id: string) {
    super(`Mission ${id} not found`);
  }
}

export class MissionObjectiveNotFoundError extends NotFoundException {
  constructor(id: string) {
    super(`Mission objective ${id} not found`);
  }
}

/**
 * Thrown when a mission has already reached a terminal status. Advancing a
 * finished mission is a caller bug, not a no-op — silently ignoring it would
 * leave the HUD showing a pipeline that never moves with no explanation.
 */
export class MissionNotRunnableError extends ConflictException {
  constructor(id: string, status: string) {
    super(`Mission ${id} is ${status} and cannot be advanced`);
  }
}

export class MissionPipelineEmptyError extends BadRequestException {
  constructor(id: string) {
    super(`Mission ${id} has no phases to run`);
  }
}
