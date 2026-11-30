import { ConflictException, NotFoundException } from '@nestjs/common';

/** Domain-level errors mapped to HTTP by Nest's exception layer. */
export class McpServerNotFoundError extends NotFoundException {
  constructor(id: string) {
    super(`MCP server ${id} not found`);
  }
}

export class McpServerNameTakenError extends ConflictException {
  constructor(name: string) {
    super(`An MCP server named "${name}" already exists`);
  }
}
