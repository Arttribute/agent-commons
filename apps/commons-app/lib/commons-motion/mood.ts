import type { Mood } from './agent';

// Fallback when the model sends no tags. First match wins, safety first.
const CUES: [RegExp, Mood][] = [
  [/\b(warning|dangerous|security risk|cannot be undone|can'?t be undone|be careful|stay safe)\b/i, 'alert'],
  [/\b(ha ?ha|lol|just kidding)\b/i, 'laugh'],
  [/\b(you got it|you did it|great job|well done|hooray|all done|it works|congratulations|brilliant)\b/i, 'cheer'],
  [/\b(oh no|uh oh|oops|i'?m sorry|sorry)\b/i, 'worried'],
  [/\b(i have an idea|here'?s an idea|what if|here'?s a trick|clever)\b/i, 'idea'],
  [/\b(wow|whoa|amazing|incredible|believe it or not)\b/i, 'wow'],
  [/\b(can'?t wait|so exciting|exciting|launch day)\b/i, 'starry'],
  [/^\s*(hi|hello|hey)\b/i, 'hello'],
  [/\b(kind of you|thank you|love)\b/i, 'love'],
  [/\?\s*$/, 'curious'],
];
/** Guess a mood from one sentence. Returns null when nothing stands out. */
export const inferMood = (sentence: string): Mood | null => CUES.find(([r]) => r.test(sentence))?.[1] ?? null;
