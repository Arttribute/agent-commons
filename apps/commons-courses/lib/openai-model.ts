/**
 * The first named model OpenAI still runs. Courses and settings saved before
 * 2027 may name a GPT-3, GPT-4 or o-series model, which it has stopped.
 */
export const openAIModel = (fallback: string, ...names: (string | undefined)[]) =>
  names.find((name) => name && !/^(gpt-[34]|o\d)/.test(name)) ?? fallback;
