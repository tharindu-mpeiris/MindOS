import { Global, Module } from '@nestjs/common';
import { McpService } from './mcp.service';
import { McpServerController } from './mcp-server.controller';
import { McpServerService } from './application/mcp-server.service';
import { McpServerRepository } from './application/mcp-server.repository.port';
import { PrismaMcpServerRepository } from './infrastructure/prisma-mcp-server.repository';
import { McpConnectionProbe } from './infrastructure/mcp-connection.probe';
import { MCP_CONNECTION_PROBE } from './application/mcp-connection-probe.port';

/**
 * MCP module. `McpService` is the in-process tool hub (global so any feature can
 * register tools); `McpServerService` owns the persisted server configurations
 * the user manages from the workspace UI.
 */
@Global()
@Module({
  controllers: [McpServerController],
  providers: [
    McpService,
    McpServerService,
    { provide: MCP_CONNECTION_PROBE, useClass: McpConnectionProbe },
    { provide: McpServerRepository, useClass: PrismaMcpServerRepository },
  ],
  exports: [McpService, McpServerService],
})
export class McpModule {}
