/**
 * Contract test: the desktop agrees with contracts/desktop-protocol.json, as the Python agent
 * does in tests/unit/test_voice_agent.py.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTIONS, ACTIVITIES, parseCommand, RPC, schemas } from '../../src/shared/desktop-protocol';

const contract = JSON.parse(
  readFileSync(resolve(__dirname, '../../../contracts/desktop-protocol.json'), 'utf8'),
) as {
  rpc: { command: string; event: string };
  actions: Record<string, { access: string; reason?: string }>;
  activities: string[];
  valid: { commands: unknown[]; results: unknown[]; events: unknown[] };
  invalid: { commands: unknown[]; results: unknown[]; events: unknown[] };
};

describe('desktop protocol contract', () => {
  it('uses the same RPC methods and action catalogue', () => {
    expect(RPC).toEqual(contract.rpc);
    expect(ACTIONS).toEqual(contract.actions);
    expect(ACTIVITIES).toEqual(contract.activities);
  });

  it.each(contract.valid.commands)('accepts %j', (command) => {
    expect(parseCommand(command)).not.toHaveProperty('error');
  });

  it.each(contract.invalid.commands)('refuses %j', (command) => {
    expect(parseCommand(command)).toHaveProperty('error');
  });

  it.each(contract.valid.results)('produces results the agent accepts: %j', (result) => {
    expect(schemas.result.safeParse(result).success).toBe(true);
  });

  it.each(contract.valid.events)('sends events the agent accepts: %j', (event) => {
    expect(schemas.event.safeParse(event).success).toBe(true);
  });

  it.each(contract.invalid.events)('never sends malformed events: %j', (event) => {
    expect(schemas.event.safeParse(event).success).toBe(false);
  });
});
