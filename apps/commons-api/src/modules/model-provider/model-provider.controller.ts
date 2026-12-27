import { Controller, Get, Header, NotFoundException, Req } from '@nestjs/common';
import type { Request } from 'express';
import { modelList } from '~/catalog/catalog';
import { Public } from '../auth/public.decorator';

@Controller('v1/models')
export class ModelProviderController {
  /** Text models, as a flat list and grouped by provider. */
  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  async list() {
    const data = await modelList();
    const grouped: Record<string, typeof data> = {};
    for (const entry of data) (grouped[entry.provider] ??= []).push(entry);
    return { object: 'list', data, grouped };
  }

  /** One model. Some IDs contain a slash, so the rest of the path is the ID. */
  @Public()
  @Get('*id')
  async one(@Req() req: Request) {
    const id = decodeURIComponent(req.path.replace(/^\/v1\/models\//, ''));
    const model = (await modelList()).find(
      (entry) => entry.id === id || `${entry.provider}/${entry.id}` === id,
    );
    if (!model)
      throw new NotFoundException({
        error: { type: 'invalid_request_error', code: 'model_not_found', message: `There is no model called ${id.slice(0, 80)}.` },
      });
    return model;
  }
}
