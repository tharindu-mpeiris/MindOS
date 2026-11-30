import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { SessionUser } from '@mindos/shared';
import { getLocalUser } from '../local-user';

/**
 * Injects the current user. Authentication is disabled (single-user mode), so
 * this always resolves to the local user provisioned at boot.
 * `@CurrentUser() user: SessionUser` or `@CurrentUser('id') userId: string`.
 */
export const CurrentUser = createParamDecorator(
  (data: keyof SessionUser | undefined, _ctx: ExecutionContext) => {
    const user = getLocalUser();
    return data ? user[data] : user;
  },
);
