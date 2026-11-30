import { Controller, Get } from '@nestjs/common';
import { ToolRegistryService } from '../application/tool-registry.service';

@Controller('tools')
export class ToolsController {
  constructor(private readonly registry: ToolRegistryService) {}

  /**
   * Tool inventory, including unavailable tools and why.
   *
   * Reporting `available: false` with a reason rather than silently omitting
   * the tool lets the UI explain a missing capability instead of the user
   * wondering why the agent "forgot" how to do something.
   */
  @Get()
  list(): {
    tools: ReturnType<ToolRegistryService['inventory']>;
  } {
    return { tools: this.registry.inventory() };
  }
}
