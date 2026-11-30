import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  createEdgeSchema,
  createNodeSchema,
  type CreateEdgeInput,
  type CreateNodeInput,
  type GraphDTO,
  type GraphEdgeDTO,
  type GraphNodeDTO,
} from '@mindos/shared';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../core/pipes/zod-validation.pipe';
import { GraphService } from './graph.service';

@Controller('graph')
export class GraphController {
  constructor(private readonly graph: GraphService) {}

  @Get()
  getGraph(@CurrentUser('id') userId: string): Promise<GraphDTO> {
    return this.graph.getGraph(userId);
  }

  @Post('generate')
  generate(@CurrentUser('id') userId: string): Promise<GraphDTO> {
    return this.graph.generateFromEntities(userId);
  }

  @Post('nodes')
  createNode(
    @CurrentUser('id') userId: string,
    @Body(new ZodValidationPipe(createNodeSchema)) dto: CreateNodeInput,
  ): Promise<GraphNodeDTO> {
    return this.graph.createNode(userId, dto);
  }

  @Post('edges')
  createEdge(
    @CurrentUser('id') userId: string,
    @Body(new ZodValidationPipe(createEdgeSchema)) dto: CreateEdgeInput,
  ): Promise<GraphEdgeDTO> {
    return this.graph.createEdge(userId, dto);
  }
}
