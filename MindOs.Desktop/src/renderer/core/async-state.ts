/**
 * The one shape every asynchronous action exposes, so every component renders the same four
 * states the same way.
 */

/** Where an async action is. */
export type AsyncStatus = 'idle' | 'loading' | 'success' | 'error';
