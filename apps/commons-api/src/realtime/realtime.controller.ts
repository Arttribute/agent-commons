import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import {
  requireProject,
  type ProjectRequest,
} from '~/partner/runtime.controller';
import { RealtimeService } from './realtime.service';

function callId(value: string) {
  if (!z.string().uuid().safeParse(value).success)
    throw new BadRequestException('Invalid call ID');
  return value;
}

@Controller({ version: '1', path: 'realtime/calls' })
export class RealtimeController {
  constructor(private readonly realtime: RealtimeService) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  async start(@Req() req: ProjectRequest, @Body() body: unknown) {
    const p = requireProject(req, 'runtime:realtime');
    return { data: await this.realtime.start(p, body) };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async read(@Req() req: ProjectRequest, @Param('id') id: string) {
    const p = requireProject(req, 'runtime:realtime');
    return { data: await this.realtime.read(p, callId(id)) };
  }

  @Post(':id/messages')
  @HttpCode(202)
  async tell(
    @Req() req: ProjectRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const p = requireProject(req, 'runtime:realtime');
    return { data: await this.realtime.tell(p, callId(id), body) };
  }

  @Delete(':id')
  async end(@Req() req: ProjectRequest, @Param('id') id: string) {
    const p = requireProject(req, 'runtime:realtime');
    return { data: await this.realtime.end(p, callId(id)) };
  }
}
