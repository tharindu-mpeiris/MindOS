import { Module } from '@nestjs/common';
import { GraphModule } from '../graph/graph.module';
import { CircuitBreakerRegistry } from '../agent/domain/circuit-breaker';
import { TURN_REPOSITORY } from '../agent/application/ports/turn.repository.port';
import { PrismaTurnRepository } from '../agent/infrastructure/prisma-turn.repository';
import { ToolRegistryService } from './application/tool-registry.service';
import { ToolExecutorService } from './application/tool-executor.service';
import { ConfirmationService } from './application/confirmation.service';
import { BuiltinToolsProvider } from './infrastructure/builtin-tools.provider';
import { ToolsController } from './presentation/tools.controller';

/**
 * Tool registry, executor and confirmation gate.
 *
 * The breaker registry is a single shared instance: it must be shared between
 * the executor (which records failures) and the registry (which hides tripped
 * tools from the model). Two instances would mean tools kept being offered
 * after they started failing.
 */
@Module({
  imports: [GraphModule],
  controllers: [ToolsController],
  providers: [
    { provide: CircuitBreakerRegistry, useFactory: () => new CircuitBreakerRegistry() },
    { provide: TURN_REPOSITORY, useClass: PrismaTurnRepository },
    ToolRegistryService,
    ToolExecutorService,
    ConfirmationService,
    BuiltinToolsProvider,
  ],
  exports: [ToolRegistryService, ToolExecutorService, ConfirmationService],
})
export class ToolsModule {}
