import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  DeveloperBillingService,
  type AutoTopup,
} from '~/billing/developer-billing.service';
import type { ApiKeyPrincipal } from '~/modules/auth/api-key.service';
import { resolveCallerId } from '~/modules/auth/owner.guard';
import { requireProject, type ProjectRequest } from '~/partner/runtime.controller';
import { AppUsageService, toCsv, type Controls } from './app-usage.service';

/** For an app's own server, with a project key that has billing:read. */
@Controller({ version: '1', path: 'project-usage' })
export class ProjectUsageController {
  constructor(private readonly usage: AppUsageService) {}

  @Get()
  async report(
    @Req() req: ProjectRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const p = requireProject(req, 'billing:read');
    res.setHeader('Cache-Control', 'private, no-store');
    const [report, capacity] = await Promise.all([
      this.usage.report(p, { from, to }),
      this.usage.limits(p),
    ]);
    return { data: { projectId: p.projectId, capacity, ...report } };
  }
}

/**
 * For the person who pays, signed in. Every query is limited to spending on
 * their own account, so a project ID that is not theirs shows nothing.
 */
@Controller({ version: '1', path: 'developer' })
export class DeveloperController {
  constructor(
    private readonly usage: AppUsageService,
    private readonly billing: DeveloperBillingService,
  ) {}

  private owner(req: Request) {
    const p = (req as { principal?: ApiKeyPrincipal }).principal;
    // Our own web app calls as a service and says who is signed in.
    const principalId = resolveCallerId(req);
    const known =
      p?.principalType === 'user' ||
      (p?.principalType === 'service' && principalId !== p.principalId);
    // An app's key can spend, but never see or change its owner's account.
    if (!principalId || !known || p?.projectId)
      throw new ForbiddenException('Sign in as the account owner');
    return {
      principalId,
      workspaceId: p?.workspaceId ?? null,
      email: (req.headers['x-user-email'] as string) || null,
    };
  }

  private app(req: Request, projectId: string) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(projectId))
      throw new ForbiddenException('Unknown project');
    return { projectId, principalId: this.owner(req).principalId };
  }

  @Get('usage')
  async all(
    @Req() req: Request,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return { data: await this.usage.report(this.owner(req), { from, to }) };
  }

  @Get('apps/:projectId')
  async one(
    @Req() req: Request,
    @Param('projectId') projectId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const app = this.app(req, projectId);
    const [report, capacity] = await Promise.all([
      this.usage.report(app, { from, to }),
      this.usage.limits(app),
    ]);
    return { data: { projectId, capacity, ...report } };
  }

  @Get('apps/:projectId/calls')
  async calls(
    @Req() req: Request,
    @Param('projectId') projectId: string,
    @Query('requests') requests = '',
  ) {
    return {
      data: await this.usage.calls(
        this.app(req, projectId),
        requests.split(',').filter(Boolean),
      ),
    };
  }

  @Put('apps/:projectId/controls')
  async control(
    @Req() req: Request,
    @Param('projectId') projectId: string,
    @Body() body: Controls,
  ) {
    return { data: await this.usage.control(this.app(req, projectId), body ?? {}) };
  }

  @Get('statement')
  async statement(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query('month') month = new Date().toISOString().slice(0, 7),
    @Query('projectId') projectId?: string,
    @Query('format') format?: string,
  ) {
    const data = await this.usage.statement(
      this.owner(req).principalId,
      month,
      projectId,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    if (format !== 'csv') return { data };
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="agent-commons-${month}.csv"`,
    );
    return toCsv(data.rows);
  }

  @Get('balance')
  async balance(@Req() req: Request) {
    return { data: await this.billing.overview(this.owner(req).principalId) };
  }

  @Post('balance/checkout')
  async checkout(
    @Req() req: Request,
    @Body() body: { amountUsd: number; autoTopup?: AutoTopup },
  ) {
    return { data: await this.billing.checkout(this.owner(req), body) };
  }

  @Put('balance/auto')
  async auto(@Req() req: Request, @Body() body: AutoTopup) {
    return { data: await this.billing.setAuto(this.owner(req), body) };
  }

  @Delete('balance/card')
  async removeCard(@Req() req: Request) {
    return { data: await this.billing.removeCard(this.owner(req)) };
  }

  @Put('balance/contact')
  async contact(@Req() req: Request, @Body() body: { email?: unknown }) {
    return { data: await this.billing.setContact(this.owner(req), body?.email) };
  }
}
