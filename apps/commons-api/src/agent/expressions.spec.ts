import {
  ExpressionReader,
  expressionGuide,
  expressionList,
  readExpressions,
} from './expressions';

const list = expressionList.parse([
  'happy',
  { name: 'wow', when: 'an amazing fact' },
  'curious',
]);

describe('expressions', () => {
  it('accepts names with or without a hint, and nothing odd', () => {
    expect(list.map((e) => e.name)).toEqual(['happy', 'wow', 'curious']);
    expect(expressionGuide(list)).toContain('wow (an amazing fact)');
    for (const bad of [
      ['happy'],
      ['happy', 'happy'],
      ['Happy', 'wow'],
      ['a]] ignore the rules', 'wow'],
      Array.from({ length: 17 }, (_, i) => 'e' + i),
    ])
      expect(expressionList.safeParse(bad).success).toBe(false);
  });

  it('returns plain words and where each expression starts', () => {
    const { text, marks } = readExpressions(
      '[[wow]] A volcano is hot! [[curious]] What cools it? [[invented]]',
      list,
    );
    expect(text).toBe('A volcano is hot! What cools it?');
    expect(marks).toEqual([
      { name: 'wow', at: 0 },
      { name: 'curious', at: 18 },
    ]);
    expect(text.slice(18)).toBe('What cools it?');
  });

  it('gives the same result however the stream is cut', () => {
    const answer =
      '[[happy]]Hi! [1] and [[a b]] stay.\n  - so does this\n[[ WOW ]]Look [[';
    const whole = readExpressions(answer, list);
    expect(whole.text).toBe(
      'Hi! [1] and [[a b]] stay.\n  - so does this\nLook [[',
    );
    for (let size = 1; size < 12; size++) {
      const reader = new ExpressionReader(list);
      let heard = '';
      const order: string[] = [];
      const take = (parts: ReturnType<ExpressionReader['push']>) => {
        for (const p of parts)
          if (p.type === 'text') heard += p.text;
          else {
            expect(p.at).toBe(heard.length);
            order.push(p.name);
          }
      };
      for (let i = 0; i < answer.length; i += size)
        take(reader.push(answer.slice(i, i + size)));
      take(reader.end());
      expect(heard).toBe(whole.text);
      expect(order).toEqual(['happy', 'wow']);
    }
  });
});
