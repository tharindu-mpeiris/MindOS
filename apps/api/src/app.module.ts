import { Module } from '@nestjs/common';
import { CoreModule } from './core/core.module';
import { GeminiModule } from './modules/gemini/gemini.module';
import { AiModule } from './modules/ai/ai.module';
import { McpModule } from './modules/mcp/mcp.module';
import { ChatModule } from './modules/chat/chat.module';
import { GraphModule } from './modules/graph/graph.module';
import { AgentModule } from './modules/agent/agent.module';
import { ToolsModule } from './modules/tools/tools.module';
import { MemoryModule } from './modules/memory/memory.module';
import { MissionModule } from './modules/mission/mission.module';
import { VoiceModule } from './modules/voice/voice.module';
import { HealthController } from './health.controller';

/**
 * Root module. CoreModule (config/logging/prisma/redis), GeminiModule (the
 * single model egress point), AiModule (RAG port), and McpModule (tool hub)
 * are foundational. Feature verticals: chat, knowledge graph, Mission Control
 * (the HUD's phase/objective domain), and the MINDOS voice agent.
 * Authentication is disabled — every request runs as the single local user
 * (see auth/local-user.ts).
 */
@Module({
  imports: [
    CoreModule,
    GeminiModule,
    AiModule,
    McpModule,
    ChatModule,
    GraphModule,
    AgentModule,
    ToolsModule,
    MemoryModule,
    MissionModule,
    VoiceModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
