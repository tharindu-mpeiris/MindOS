import type { Socket } from 'socket.io';
import { getLocalUserId } from '../../auth/local-user';

/**
 * Resolve the user for a Socket.IO handshake. Authentication is disabled
 * (single-user mode), so every socket is attributed to the local user.
 * Kept async so gateways keep their existing `await` call sites.
 */
export async function authenticateSocket(
  _client: Socket,
): Promise<string | null> {
  return getLocalUserId();
}
