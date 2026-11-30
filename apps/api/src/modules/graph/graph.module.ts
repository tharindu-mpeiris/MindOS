import { Module } from '@nestjs/common';
import { GraphController } from './graph.controller';
import { GraphGateway } from './graph.gateway';
import { GraphService } from './graph.service';
import { GraphEvents } from './graph.events';

/**
 * Knowledge graph feature. Exports GraphService so the voice agent can grow the
 * graph, and GraphEvents drives real-time fan-out via the gateway.
 */
@Module({
  controllers: [GraphController],
  providers: [GraphService, GraphEvents, GraphGateway],
  exports: [GraphService],
})
export class GraphModule {}
