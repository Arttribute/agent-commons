import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { IsArray, IsBoolean, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { MemoryService, MemoryType } from './memory.service';
import { OwnerGuard, OwnerOnly } from '~/modules/auth';

const memoryTypes = ['episodic', 'semantic', 'procedural'];

export class CreateMemoryDto {
  @IsString()
  @IsNotEmpty()
  agentId!: string;
  @IsOptional()
  @IsUUID()
  sessionId?: string;
  @IsOptional()
  @IsIn(memoryTypes)
  memoryType?: MemoryType;
  @IsString()
  @IsNotEmpty()
  content!: string;
  @IsString()
  @IsNotEmpty()
  summary!: string;
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  importanceScore?: number;
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];
}

export class UpdateMemoryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  content?: string;
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  summary?: string;
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  importanceScore?: number;
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
  @IsOptional()
  @IsIn(memoryTypes)
  memoryType?: MemoryType;
}

@Controller('memory')
@UseGuards(OwnerGuard)
export class MemoryController {
  constructor(private memoryService: MemoryService) {}

  /** POST /v1/memory/shared-scopes — create an attributed team-memory scope. */
  @Post('shared-scopes')
  @Version('1')
  async createSharedScope(
    @Body() dto: { name: string; description?: string; agentIds: string[] },
    @Req() req: any,
  ) {
    const principal = req.principal;
    if (principal?.principalType !== 'user') {
      throw new ForbiddenException('A user principal is required');
    }
    return {
      data: await this.memoryService.createSharedScope({
        ownerUserId: principal.principalId,
        workspaceId: principal.workspaceId,
        ...dto,
      }),
    };
  }

  /** GET /v1/memory/shared-scopes/agents/:agentId */
  @Get('shared-scopes/agents/:agentId')
  @Version('1')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  async sharedScopes(@Param('agentId') agentId: string) {
    return { data: await this.memoryService.getSharedScopesForAgent(agentId) };
  }

  /** GET /v1/memory/agents/:agentId — list all memories for an agent */
  @Get('agents/:agentId')
  @Version('1')
  @UseGuards(OwnerGuard)
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  async list(
    @Param('agentId') agentId: string,
    @Query('type') type?: MemoryType,
    @Query('limit') limit?: string,
  ) {
    const data = await this.memoryService.getMemories(agentId, {
      activeOnly: true,
      type,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
    return { data };
  }

  /** GET /v1/memory/agents/:agentId/stats */
  @Get('agents/:agentId/stats')
  @Version('1')
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  async stats(@Param('agentId') agentId: string) {
    const data = await this.memoryService.getStats(agentId);
    return { data };
  }

  /** GET /v1/memory/agents/:agentId/retrieve?q=<query> */
  @Get('agents/:agentId/retrieve')
  @Version('1')
  @OwnerOnly({ table: 'agent', idParam: 'agentId' })
  async retrieve(
    @Param('agentId') agentId: string,
    @Query('q') query: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.memoryService.retrieveRelevant(
      agentId,
      query ?? '',
      limit ? parseInt(limit, 10) : 10,
    );
    return { data };
  }

  /** GET /v1/memory/:memoryId */
  @Get(':memoryId')
  @Version('1')
  @OwnerOnly({ table: 'memory', idParam: 'memoryId' })
  async getOne(@Param('memoryId') memoryId: string) {
    const data = await this.memoryService.getMemory(memoryId);
    if (!data) throw new NotFoundException('Memory not found');
    return { data };
  }

  /** POST /v1/memory — manually create a memory */
  @Post()
  @Version('1')
  @OwnerOnly({ table: 'agent', idBody: 'agentId' })
  async create(@Body() dto: CreateMemoryDto) {
    const data = await this.memoryService.createMemory({
      agentId: dto.agentId,
      sessionId: dto.sessionId,
      memoryType: dto.memoryType ?? 'semantic',
      content: dto.content,
      summary: dto.summary,
      importanceScore: dto.importanceScore ?? 0.5,
      tags: dto.tags ?? [],
      sourceType: 'manual',
      isActive: true,
    });
    return { data };
  }

  /** PATCH /v1/memory/:memoryId */
  @Patch(':memoryId')
  @Version('1')
  @OwnerOnly({ table: 'memory', idParam: 'memoryId' })
  async update(
    @Param('memoryId') memoryId: string,
    @Body() dto: UpdateMemoryDto,
  ) {
    const data = await this.memoryService.updateMemory(memoryId, dto);
    if (!data) throw new NotFoundException('Memory not found');
    return { data };
  }

  /** DELETE /v1/memory/:memoryId */
  @Delete(':memoryId')
  @Version('1')
  @HttpCode(204)
  @OwnerOnly({ table: 'memory', idParam: 'memoryId' })
  async remove(@Param('memoryId') memoryId: string): Promise<void> {
    await this.memoryService.deleteMemory(memoryId);
  }
}
