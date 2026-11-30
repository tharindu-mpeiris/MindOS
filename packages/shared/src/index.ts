/**
 * @mindos/shared — framework-agnostic contracts shared across web, api, and (via
 * generated JSON schema) the ai service. Keep this package free of runtime
 * dependencies other than zod so it can be imported anywhere.
 */

export * from './constants';
export * from './models';
export * from './types/common';
export * from './contracts/auth';
export * from './contracts/chat';
export * from './contracts/note';
export * from './contracts/file';
export * from './contracts/memory';
export * from './contracts/task';
export * from './contracts/calendar';
export * from './contracts/graph';
export * from './contracts/agent';
export * from './contracts/mcp';
export * from './contracts/mission';
export * from './contracts/settings-panel';
export * from './contracts/voice-agent';
export * from './contracts/rag';

// Pure domain logic shared by the API and the worker. Framework-free, so both
// consume one implementation instead of drifting copies.
export * from './domain/memory-extraction';
export * from './domain/memory-dedup';
