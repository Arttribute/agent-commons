import { Controller, Get, Header, HttpCode, Post, Req, Res, type RawBodyRequest } from '@nestjs/common';
import { Public } from '~/modules/auth';
import { cameraDocument } from './meeting-camera';
import type { Request, Response } from 'express';
import { MeetingPlaybackService } from './meeting-playback.service';

@Controller('v1/meeting-events')
export class MeetingEventsController {
  constructor(private readonly playback: MeetingPlaybackService) {}

  @Public()
  @Get('camera')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=300')
  @Header('Permissions-Policy', 'camera=(), microphone=(), display-capture=(), geolocation=()')
  camera(@Res({ passthrough: true }) res: Response) {
    const { html, policy } = cameraDocument();
    res.setHeader('Content-Security-Policy', policy);
    return html;
  }

  // Give the same empty acknowledgement for ignored requests. Do not log
  // transcript events or expose bot IDs, speaker status or signature results.
  @Public()
  @Post('recall')
  @HttpCode(204)
  async recall(@Req() req: RawBodyRequest<Request>) {
    if (req.rawBody) await this.playback.event(req.headers, req.rawBody, req.body);
  }
}
