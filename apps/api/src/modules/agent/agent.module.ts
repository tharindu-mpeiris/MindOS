import { Module } from '@nestjs/common';
import { GraphModule } from '../graph/graph.module';
import { MemoryModule } from '../memory/memory.module';
import { AgentGateway } from './agent.gateway';
import { BuiltinToolsService } from './tools/builtin-tools.service';
import { ConversationService } from './application/conversation.service';
import { TurnRuntimeService } from './application/turn-runtime.service';
import { BOOTSTRAP_REPOSITORY } from './application/ports/bootstrap.repository.port';
import { TURN_REPOSITORY } from './application/ports/turn.repository.port';
import { PrismaBootstrapRepository } from './infrastructure/prisma-bootstrap.repository';
import { PrismaTurnRepository } from './infrastructure/prisma-turn.repository';
import { PromptRegistry } from './prompts/prompt.registry';

/**
 * The MINDOS agent.
 *
 * Imports GraphModule so the built-in tools can grow the knowledge graph, and
 * MemoryModule for context assembly. GeminiService (model egress), AiPort (RAG)
 * and McpService (tool hub) arrive from global modules.
 *
 * `VoiceAgentService` — the original bounded tool loop — has been removed. It
 * duplicated the runtime's job without turn persistence, cancellation or
 * circuit breaking, and porting it to Gemini would have meant maintaining two
 * tool-calling implementations that inevitably drift. AgentGateway now runs
 * every turn through ConversationService → TurnRuntimeService, which is the
 * path the voice worker and the internal turn API already used.
 */
@Module({
  imports: [GraphModule, MemoryModule],
  providers: [
    ConversationService,
    TurnRuntimeService,
    PromptRegistry,
    AgentGateway,
    BuiltinToolsService,
    { provide: TURN_REPOSITORY, useClass: PrismaTurnRepository },
    { provide: BOOTSTRAP_REPOSITORY, useClass: PrismaBootstrapRepository },
  ],
  exports: [ConversationService, TurnRuntimeService],
})
export class AgentModule {}
