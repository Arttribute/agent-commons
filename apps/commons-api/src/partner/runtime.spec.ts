import {
  probabilities,
  requireProject,
  RuntimeController,
} from './runtime.controller';
const principal = {
  principalId: 'owner',
  projectId: 'p',
  workspaceId: 'w',
  authMethod: 'gateway',
  scopes: ['runtime:decisions'],
};
describe('project runtime', () => {
  it('requires the exact signed project scope', () => {
    expect(
      requireProject({ principal } as any, 'runtime:decisions').projectId,
    ).toBe('p');
    for (const change of [
      { authMethod: 'identity_token' },
      { projectId: null },
      { scopes: ['agents:run'] },
    ])
      expect(() =>
        requireProject(
          { principal: { ...principal, ...change } } as any,
          'runtime:decisions',
        ),
      ).toThrow();
  });
  it('rejects missing, duplicate or invalid model scores', () => {
    const a = { name: 'safety', probability: 0.01 };
    expect(probabilities({ answers: [a] }, ['safety'])).toEqual({
      safety: 0.01,
    });
    for (const answers of [
      [a, a],
      [{ ...a, probability: 2 }],
      [],
      [{ ...a, name: 'wrong' }],
    ])
      expect(() => probabilities({ answers }, ['safety'])).toThrow();
  });
  it('rejects duplicate predicates and user-supplied models before billing', async () => {
    const svc = new RuntimeController({} as any);
    const q = { name: 'a', instructions: 'classify' };
    for (const body of [
      { questions: [q, q], input: 'hi' },
      { questions: [q], input: 'hi', model: 'xx' },
    ])
      await expect(
        svc.decide({ principal } as any, body, {} as any),
      ).rejects.toThrow('Supply text');
  });
});
