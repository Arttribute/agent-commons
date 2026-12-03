import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { CreateMemoryDto, UpdateMemoryDto } from './memory.controller';

jest.mock('./memory.service', () => ({ MemoryService: class MemoryService {} }));
jest.mock('~/modules/auth', () => ({
  OwnerGuard: class OwnerGuard {},
  OwnerOnly: () => () => {},
}));

const pipe = new ValidationPipe({ transform: true, whitelist: true });
const body = (metatype: ArgumentMetadata['metatype']): ArgumentMetadata => ({ type: 'body', metatype });

describe('agent memory request validation', () => {
  it('preserves the supplied agent and preference through the global validation pipe', async () => {
    const input = { agentId: 'agt_common_market', content: 'Prefers compute by the minute.',
      summary: 'Compute purchasing preference', memoryType: 'semantic', importanceScore: 0.65, tags: ['common-market-preference'] };
    await expect(pipe.transform({ ...input, unexpected: true }, body(CreateMemoryDto))).resolves.toEqual(input);
  });

  it('checks required fields and keeps explicitly supplied update values', async () => {
    await expect(pipe.transform({ content: 'Incomplete' }, body(CreateMemoryDto))).rejects.toThrow('Bad Request');
    await expect(pipe.transform({ importanceScore: 1.5 }, body(UpdateMemoryDto))).rejects.toThrow('Bad Request');
    await expect(pipe.transform({ isActive: false, tags: ['compute'] }, body(UpdateMemoryDto)))
      .resolves.toEqual({ isActive: false, tags: ['compute'] });
  });
});
