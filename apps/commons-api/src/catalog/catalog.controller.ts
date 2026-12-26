import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '~/modules/auth/public.decorator';
import { catalog } from './catalog';

/** Public: what we offer and what it costs, with nothing about the caller. */
@Controller('v1/catalog')
export class CatalogController {
  private saved?: { until: number; value: ReturnType<typeof catalog> };

  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=600')
  async read() {
    if (!this.saved || this.saved.until < Date.now()) {
      const value = catalog();
      this.saved = { until: Date.now() + 30_000, value };
      value.catch(() => (this.saved = undefined));
    }
    return { data: await this.saved.value };
  }
}
