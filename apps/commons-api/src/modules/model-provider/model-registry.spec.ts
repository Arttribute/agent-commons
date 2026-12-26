import { calculateCost, getModelInfo } from './model-registry';

describe('model registry billing', () => {
  it('registers Astra 6.3 for setup with photos, tools and streaming', () => {
    expect(getModelInfo('openai', 'gpt-6.3-astra')).toMatchObject({
      tier: 'frontier', supportsVision: true, supportsStreaming: true, supportsTools: true,
    });
    expect(calculateCost('openai', 'gpt-6.3-astra', 100_000, 1_000, 80_000)).toBeCloseTo(0.232, 8);
    expect(calculateCost('openai', 'gpt-6.3-astra', 1_000_000, 1_000_000)).toBe(76);
  });
  it('prices the premium GPT families with their published cache and long-context rates', () => {
    expect(calculateCost('openai', 'gpt-6.2-astra', 1_000_000, 1_000_000)).toBe(76);
    expect(calculateCost('openai', 'gpt-6.2-sol', 1_000, 1_000)).toBeCloseTo(0.012, 8);
    expect(calculateCost('openai', 'gpt-5.6-sol', 1_000, 1_000)).toBeCloseTo(0.035, 8);
    expect(getModelInfo('openai', 'gpt-6.2-astra')?.tier).toBe('frontier');
  });
  it('uses the current GPT-5.4 mini token prices', () => {
    expect(calculateCost('openai', 'gpt-5.4-mini', 1_000_000, 1_000_000)).toBe(
      5.25,
    );
  });

  it('applies GPT-5.4 long-context multipliers to the full request', () => {
    expect(calculateCost('openai', 'gpt-5.4', 300_000, 10_000)).toBeCloseTo(
      1.725,
      10,
    );
  });

  it('charges cached input at the provider cache-read rate', () => {
    expect(
      calculateCost('openai', 'gpt-5.4', 100_000, 1_000, 80_000),
    ).toBeCloseTo(0.085, 10);
    expect(
      calculateCost('anthropic', 'claude-sonnet-4-6', 100_000, 1_000, 80_000),
    ).toBeCloseTo(0.099, 10);
  });

  it('charges the provider premium for tokens written to its cache', () => {
    const plain = calculateCost('anthropic', 'claude-sonnet-4-6', 100_000, 1_000);
    expect(
      calculateCost('anthropic', 'claude-sonnet-4-6', 100_000, 1_000, 0, 80_000) - plain,
    ).toBeCloseTo(0.06, 10);
  });

  it('uses current Claude Opus 4.6 and Haiku 4.5 prices', () => {
    expect(
      calculateCost('anthropic', 'claude-opus-4-6', 1000, 1000),
    ).toBeCloseTo(0.03, 10);
    expect(
      calculateCost('anthropic', 'claude-haiku-4-5-20251001', 1000, 1000),
    ).toBeCloseTo(0.006, 10);
  });

  it('prices ModelArk input, cached input, and output separately', () => {
    expect(calculateCost('byteplus', 'deepseek-v4-1-flash-261017', 100_000, 1_000, 80_000))
      .toBeCloseTo(0.00768, 8);
    expect(calculateCost('byteplus', 'deepseek-v4-1-flash-economy-261017', 1_000, 1_000))
      .toBeCloseTo(0.0012, 8);
    expect(calculateCost('byteplus', 'deepseek-v4-pro-ga-260813', 1_000, 1_000))
      .toBeCloseTo(0.00528, 8);
    expect(calculateCost('byteplus', 'dola-seed-2-1-turbo-260628', 1_000, 1_000))
      .toBeCloseTo(0.003, 8);
  });

  it('never invents a zero price for an unknown managed model', () => {
    expect(getModelInfo('openai', 'not-configured')).toBeUndefined();
  });
});
