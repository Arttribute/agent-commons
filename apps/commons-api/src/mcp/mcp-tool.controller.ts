import { Body, Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { McpToolDiscoveryService } from './mcp-tool-discovery.service';
import { McpOwnerGuard, type McpRequest } from './mcp-owner.guard';
import {
  McpToolResponseDto,
  McpToolListResponseDto,
} from './dto/mcp.dto';

@Controller({ version: '1', path: 'mcp/tools' })
@UseGuards(McpOwnerGuard)
export class McpToolController {
  constructor(private readonly toolDiscovery: McpToolDiscoveryService) {}

  /**
   * Get all MCP tools for an owner
   */
  @Get()
  async getToolsByOwner(
    @Req() req: McpRequest,
  ): Promise<McpToolListResponseDto> {
    const tools = await this.toolDiscovery.getToolsByOwner({
      ...req.mcpOwner!,
    });

    return {
      tools,
      total: tools.length,
    };
  }

  /**
   * Get a specific MCP tool
   */
  @Patch(':mcpToolId')
  changeApproval(@Param('mcpToolId') id: string, @Body('approvalMode') mode: unknown) {
    return this.toolDiscovery.setApproval(id, mode);
  }

  @Get(':mcpToolId')
  async getTool(
    @Param('mcpToolId') mcpToolId: string,
  ): Promise<McpToolResponseDto> {
    return await this.toolDiscovery.getTool(mcpToolId);
  }
}
