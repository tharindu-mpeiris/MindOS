import { CircuitBreakerRegistry } from '../../agent/domain/circuit-breaker';
import type { ToolDescriptor } from '../domain/tool-descriptor';
import { ToolRegistryService } from './tool-registry.service';

function tool(name: string, over: Partial<ToolDescriptor> = {}): ToolDescriptor {
  return {
    name,
    description: `does ${name}`,
    parameters: { type: 'object', properties: {} },
    source: 'BUILTIN',
    sideEffect: 'READ',
    requiresConfirmation: false,
    idempotent: true,
    execute: async () => 'ok',
    ...over,
  };
}

describe('ToolRegistryService', () => {
  let breakers: CircuitBreakerRegistry;
  let registry: ToolRegistryService;

  beforeEach(() => {
    breakers = new CircuitBreakerRegistry({
      threshold: 2,
      windowMs: 1_000,
      resetMs: 10_000,
    });
    registry = new ToolRegistryService(breakers);
    registry.register(tool('search_knowledge'));
    registry.register(tool('add_concept', { sideEffect: 'WRITE' }));
    registry.register(
      tool('send_email', { sideEffect: 'EXTERNAL', source: 'MCP' }),
    );
  });

  it('resolves every tool when no allowlist is set', () => {
    expect(registry.resolve()).toHaveLength(3);
  });

  it('applies the agent allowlist', () => {
    const names = registry
      .resolve({ allow: ['search_knowledge'] })
      .map((t) => t.name);
    expect(names).toEqual(['search_knowledge']);
  });

  it('hides a tool whose circuit is open', () => {
    // Removing it from the schema is what makes the model say "I can't reach
    // the calendar" instead of retrying a broken tool five times.
    breakers.onFailure('send_email');
    breakers.onFailure('send_email');
    expect(breakers.state('send_email')).toBe('OPEN');

    const names = registry.resolve().map((t) => t.name);
    expect(names).not.toContain('send_email');
    expect(names).toHaveLength(2);
  });

  it('omits circuit-broken tools from the model schema', () => {
    breakers.onFailure('add_concept');
    breakers.onFailure('add_concept');
    const schema = registry.toGeminiTools().map((t) => t.name);
    expect(schema).not.toContain('add_concept');
  });

  it('reports unavailable tools with a reason for the UI', () => {
    breakers.onFailure('send_email');
    breakers.onFailure('send_email');

    const entry = registry.inventory().find((t) => t.name === 'send_email');
    expect(entry).toMatchObject({
      available: false,
      unavailableReason: 'CIRCUIT_OPEN',
      sideEffect: 'EXTERNAL',
    });
  });

  it('surfaces side effects so the client can render the gate', () => {
    const inventory = registry.inventory();
    expect(inventory.find((t) => t.name === 'search_knowledge')?.sideEffect).toBe('READ');
    expect(inventory.find((t) => t.name === 'add_concept')?.sideEffect).toBe('WRITE');
    expect(inventory.find((t) => t.name === 'send_email')?.sideEffect).toBe('EXTERNAL');
  });

  it('unregisters by source, so a disconnected MCP server drops its tools', () => {
    registry.unregisterBySource('MCP');
    expect(registry.resolve().map((t) => t.name)).not.toContain('send_email');
    expect(registry.resolve()).toHaveLength(2);
  });

  it('produces a valid Gemini function declaration', () => {
    const [first] = registry.toGeminiTools({ allow: ['search_knowledge'] });
    // No `parameters`: an OBJECT schema with no properties is rejected by the
    // API, so the sanitiser omits it rather than sending an empty shell.
    expect(first).toEqual({
      name: 'search_knowledge',
      description: 'does search_knowledge',
    });
  });

  it('drops a tool whose schema Gemini cannot represent, keeping the rest', () => {
    // MCP servers are third party. One unsupported keyword rejects the whole
    // request, so an unrepresentable tool must not reach the model.
    registry.register(tool('legacy_lookup', { name: 'legacy lookup' }));

    const names = registry.toGeminiTools().map((t) => t.name);
    expect(names).not.toContain('legacy lookup');
    expect(names).toContain('search_knowledge');
  });
});
