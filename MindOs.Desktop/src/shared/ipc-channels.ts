/**
 * IPC channel names, with no dependencies at all.
 *
 * Kept apart from the payload schemas (which need zod) because the sandboxed preload script
 * can't load any module from node_modules: it imports only this file.
 */

/** Invoke channels: renderer asks, main answers. */
export const INVOKE = {
  apiRequest: 'api:request',
  authState: 'auth:state',
  authStart: 'auth:start',
  authCancel: 'auth:cancel',
  authSignOut: 'auth:sign-out',
  deviceId: 'device:id',
  dialogOpen: 'dialog:open',
} as const;

/** Send channels: renderer tells main, no answer. */
export const SEND = {
  dialogClose: 'dialog:close-self',
  configSaved: 'config:saved',
  robotDragStart: 'robot:drag-start',
  robotDragMove: 'robot:drag-move',
  robotDragEnd: 'robot:drag-end',
  robotHitTest: 'robot:set-hit-test',
  robotBubble: 'robot:bubble',
  robotMenu: 'robot:context-menu',
  robotHide: 'robot:hide',
  robotMove: 'robot:move',
  robotConversation: 'robot:conversation',
} as const;

/** Push channels: main tells renderers. */
export const PUSH = {
  authChanged: 'auth:changed',
  authSignInEnded: 'auth:sign-in-ended',
  robotLayout: 'robot:layout',
  robotWalk: 'robot:walk',
  robotWake: 'robot:wake',
  robotMenuAction: 'robot:menu-action',
  configSaved: 'config:saved',
} as const;
