import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '~/modules/database';
import { requireProject, type ProjectRequest } from './runtime.controller';

const active = sql`o.approved_at <= now() and o.revoked_at is null and o.expires_at > now()`;
function uuid(value: unknown) {
  if (!z.string().uuid().safeParse(value).success)
    throw new BadRequestException('Invalid ID');
  return value as string;
}
@Controller({ version: '1', path: 'distribution' })
export class DistributionController {
  constructor(private readonly db: DatabaseService) {}
  @Get('offers')
  async offers(@Req() req: ProjectRequest) {
    const p = requireProject(req, 'distribution:read');
    const data = await this.db
      .execute(sql`select id,publisher,content_id,revision,title,description,min_age,currency,price_minor,publisher_bps,terms_ref,expires_at
 from distribution_offer o where o.project_id=${p.projectId} and ${active} order by o.title,o.id limit 200`);
    return { data: Array.from(data) };
  }
  // A distributor cannot create paid entitlements. Only the trusted payment processor
  // writes those from a verified receipt. Free claims are idempotent.
  @Post('offers/:id/claim')
  async claim(
    @Req() req: ProjectRequest,
    @Param('id') id: string,
    @Body() body: { subject?: string },
  ) {
    const p = requireProject(req, 'distribution:claim');
    const subject = uuid(body?.subject);
    const rows = await this.db
      .execute(sql`insert into distribution_grant(offer_id,subject,receipt,paid_minor,publisher_minor,channel_minor)
 select id,${subject},'free:'||id::text||':'||${subject}::text,0,0,0 from distribution_offer o
 where o.id=${uuid(id)} and project_id=${p.projectId} and price_minor=0 and ${active}
 on conflict(receipt) do update set receipt=excluded.receipt where distribution_grant.refunded_at is null returning id`);
    if (!rows[0]) throw new NotFoundException();
    return { data: { id: rows[0].id } };
  }
  @Post('offers/:id/open')
  async open(
    @Req() req: ProjectRequest,
    @Param('id') id: string,
    @Body() body: { subject?: string },
  ) {
    const p = requireProject(req, 'distribution:read');
    const rows = await this.db
      .execute(sql`select o.id,o.publisher,o.revision,o.min_age,o.content from distribution_offer o join distribution_grant g on o.id=g.offer_id
 where o.project_id=${p.projectId} and o.id=${uuid(id)} and g.subject=${uuid(body?.subject)} and g.refunded_at is null and ${active}`);
    if (!rows[0]) throw new NotFoundException();
    return { data: rows[0] };
  }
}
