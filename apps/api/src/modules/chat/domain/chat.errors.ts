import { ForbiddenException, NotFoundException } from '@nestjs/common';

/** Domain-level errors mapped to HTTP by Nest's exception layer. */
export class ChatNotFoundError extends NotFoundException {
  constructor(id: string) {
    super(`Chat ${id} not found`);
  }
}

export class ChatAccessDeniedError extends ForbiddenException {
  constructor() {
    super('You do not have access to this chat');
  }
}
