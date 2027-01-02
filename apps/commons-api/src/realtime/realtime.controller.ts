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
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { resolveCallerId } from '~/modules/auth/owner.guard';
import { callOwner } from './agent-call';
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
    if (
      req.principal?.principalType === 'service' &&
      !req.principal.projectId
    ) {
      const owner = callOwner(req.principal, resolveCallerId(req));
      const result = z
        .object({ agentId: z.string().min(1).max(128) })
        .passthrough()
        .safeParse(body);
      if (!result.success) throw new BadRequestException('Choose an agent');
      const { agentId, ...offer } = result.data;
      return { data: await this.realtime.startForAgent(owner, agentId, offer) };
    }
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

  @Post(':id/speech')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async speech(
    @Req() req: ProjectRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const signedIn =
      req.principal?.principalType === 'service' && !req.principal.projectId;
    const p = signedIn
      ? callOwner(req.principal, resolveCallerId(req))
      : requireProject(req, 'runtime:speech');
    if (!signedIn) requireProject(req, 'runtime:realtime');
    const input = z
      .object({ text: z.string().trim().min(1).max(600) })
      .strict()
      .safeParse(body);
    if (!input.success)
      throw new BadRequestException('Supply up to 600 characters');
    const stop = new AbortController();
    res.once('close', () => stop.abort());
    const stream = await this.realtime.speech(
      p,
      callId(id),
      input.data.text,
      stop.signal,
    );
    return new StreamableFile(
      Readable.fromWeb(
        stream as import('node:stream/web').ReadableStream<Uint8Array>,
      ),
      { type: 'audio/pcm' },
    );
  }

  @Delete(':id')
  async end(@Req() req: ProjectRequest, @Param('id') id: string) {
    const p =
      req.principal?.principalType === 'service' && !req.principal.projectId
        ? callOwner(req.principal, resolveCallerId(req))
        : requireProject(req, 'runtime:realtime');
    return { data: await this.realtime.end(p, callId(id)) };
  }
}

// This is an owner-scoped agent run. Keep it outside the public, project-key
// realtime API. The gateway and the internal route both require agents:run.
@Controller({ version: '1', path: 'agents/run/voice' })
export class VoiceActionController {
  constructor(private readonly realtime: RealtimeService) {}

  @Post(':id')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async run(
    @Req() req: ProjectRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    const owner = callOwner(req.principal, resolveCallerId(req));
    const verifiedId = callId(id);
    res.setHeader('Cache-Control', 'private, no-store, no-transform');
    if (!req.headers.accept?.includes('text/event-stream')) {
      return res.status(200).json({ data: await this.realtime.action(owner, verifiedId, body) });
    }
    // Only the request that claimed the utterance receives its live browser.
    // A reconnect can collect the original answer without replaying the action.
    let heartbeat: NodeJS.Timeout | undefined;
    const write = (payload: unknown) => {
      if (res.destroyed || res.writableEnded) return;
      if (!res.headersSent) {
        res.status(200).set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
      }
      res.write('data: ' + JSON.stringify(payload) + '\n\n');
    };
    try {
      const data = await this.realtime.action(owner, verifiedId, body, (screen) => {
        if (!screen) {
          write({ pending: true });
          heartbeat = setInterval(() => write({ pending: true }), 12_000);
          return;
        }
        if (typeof screen === 'object' && 'screenRequest' in screen) write(screen);
        else if (!res.writableNeedDrain) write({ browserCheck: screen });
      });
      write({ data });
      res.end();
    } catch (error) {
      if (!res.headersSent) throw error;
      write({ error: true });
      res.end();
    } finally {
      if (heartbeat) clearInterval(heartbeat);
    }
  }
}
