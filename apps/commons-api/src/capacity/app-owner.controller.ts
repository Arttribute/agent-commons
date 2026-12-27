import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import type { ProjectRequest } from '~/partner/runtime.controller';
import { AppOwnerService } from './app-owner.service';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const holder = z.object({ principalId: id, workspaceId: id }).strict();
const move = z
  .object({ projectId: id, from: holder, to: holder, agentIds: z.array(id).max(200).default([]) })
  .strict();

/**
 * Commons Identity decides who may move a project, and then asks for it here
 * with a signed request of its own. No key or person can reach this.
 */
@Controller({ version: '1', path: 'app-owner' })
export class AppOwnerController {
  constructor(private readonly owners: AppOwnerService) {}

  private read(req: ProjectRequest, body: unknown) {
    const p = req.principal;
    if (
      p?.authMethod !== 'gateway' ||
      p.principalType !== 'service' ||
      p.principalId !== 'commons-identity' ||
      p.projectId ||
      !p.scopes?.includes('projects:move')
    )
      throw new ForbiddenException('Only Commons Identity can move a project');
    const parsed = move.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Check the move');
    return parsed.data;
  }

  @Post('preview')
  @HttpCode(200)
  async preview(@Req() req: ProjectRequest, @Body() body: unknown) {
    return { data: await this.owners.preview(this.read(req, body)) };
  }

  @Post('move')
  @HttpCode(200)
  async move(@Req() req: ProjectRequest, @Body() body: unknown) {
    return { data: await this.owners.move(this.read(req, body)) };
  }
}
