import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  createMcpServerSchema,
  updateMcpServerSchema,
  type AgentToolDescriptor,
  type CreateMcpServerInput,
  type McpProbeResultDTO,
  type McpServerDTO,
  type UpdateMcpServerInput,
} from '@mindos/shared';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../core/pipes/zod-validation.pipe';
import { McpServerService } from './application/mcp-server.service';
import type { McpServerRecord } from './application/mcp-server.repository.port';
import { McpService } from './mcp.service';

/**
 * REST surface for MCP server configuration — the backing store for the
 * workspace's MCP manager. `/mcp/tools` exposes the live tool registry so the
 * UI can show what the agent can currently call.
 */
@Controller('mcp')
export class McpServerController {
  constructor(
    private readonly servers: McpServerService,
    private readonly hub: McpService,
  ) {}

  @Get('servers')
  async list(@CurrentUser('id') userId: string): Promise<McpServerDTO[]> {
    const rows = await this.servers.list(userId);
    return rows.map(toDTO);
  }

  @Post('servers')
  async create(
    @CurrentUser('id') userId: string,
    @Body(new ZodValidationPipe(createMcpServerSchema))
    dto: CreateMcpServerInput,
  ): Promise<McpServerDTO> {
    return toDTO(await this.servers.create(userId, dto));
  }

  @Patch('servers/:id')
  async update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateMcpServerSchema))
    dto: UpdateMcpServerInput,
  ): Promise<McpServerDTO> {
    return toDTO(await this.servers.update(userId, id, dto));
  }

  @Delete('servers/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.servers.remove(userId, id);
  }

  @Post('servers/:id/default')
  async setDefault(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<McpServerDTO> {
    return toDTO(await this.servers.setDefault(userId, id));
  }

  /** Live connection check for one server. */
  @Post('servers/:id/test')
  async test(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<McpProbeResultDTO> {
    const outcome = await this.servers.test(userId, id);
    return {
      id,
      status: outcome.status,
      toolCount: outcome.toolCount,
      lastError: outcome.lastError,
      latencyMs: outcome.latencyMs,
      checkedAt: new Date().toISOString(),
    };
  }

  /** Re-probe every enabled server and return the refreshed list. */
  @Post('servers/test-all')
  async testAll(@CurrentUser('id') userId: string): Promise<McpServerDTO[]> {
    const rows = await this.servers.testAll(userId);
    return rows.map(toDTO);
  }

  /** Tools currently registered in the hub (built-in + connected MCP tools). */
  @Get('tools')
  tools(): AgentToolDescriptor[] {
    return this.hub.list();
  }
}

function toDTO(s: McpServerRecord): McpServerDTO {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    transport: s.transport,
    command: s.command,
    args: s.args,
    url: s.url,
    headers: s.headers,
    env: s.env,
    enabled: s.enabled,
    isDefault: s.isDefault,
    status: s.status,
    lastError: s.lastError,
    lastCheckedAt: s.lastCheckedAt?.toISOString() ?? null,
    toolCount: s.toolCount,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}
