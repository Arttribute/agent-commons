import { Controller, HttpCode, Post, Req, type RawBodyRequest } from '@nestjs/common';
import { Public } from '~/modules/auth';
import type { Request } from 'express';
import { MeetingPlaybackService } from './meeting-playback.service';

@Controller('v1/meeting-events')
export class MeetingEventsController {
  constructor(private readonly playback: MeetingPlaybackService) {}

  // Give the same empty acknowledgement for ignored requests. Do not log
  // transcript events or expose bot IDs, speaker status or signature results.
  @Public()
  @Post('recall')
  @HttpCode(204)
  async recall(@Req() req: RawBodyRequest<Request>) {
    if (req.rawBody) await this.playback.event(req.headers, req.rawBody, req.body);
  }
}
