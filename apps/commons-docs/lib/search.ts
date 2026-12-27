import { markdownOf } from './markdown';
import { SITE } from './site';
import { source } from './source';

type Section = { path: string; url: string; page: string; section?: string; text: string; words: Map<string, number>; title: Set<string>; length: number };

const common = new Set('a an and are as at be by can do for from how i in is it my of on or that the this to use what when with you your'.split(' '));
/** Plural and singular should find each other, and so should streaming and stream. */
const stem = (word: string) => (word.length > 4 ? word.replace(/(?:ing|ies|es|ed|s)$/, '') : word.length > 3 ? word.replace(/s$/, '') : word);
const split = (text: string) =>
  text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]+/g)?.filter((word) => !common.has(word)).map(stem) ?? [];

let ready: Promise<Section[]> | undefined;
async function sections(): Promise<Section[]> {
  const pages = await Promise.all(source.getPages().map(async (page) => {
    const text = await markdownOf(page);
    const slug = page.slugs.join('/');
    let fenced = false;
    const parts: { section?: string; lines: string[] }[] = [{ lines: [] }];
    for (const line of text.split('\n').slice(1)) {
      if (line.trimStart().startsWith('```')) fenced = !fenced;
      const heading = fenced ? null : /^#{2,3} (.+)$/.exec(line);
      if (heading) parts.push({ section: heading[1].replace(/`/g, ''), lines: [] });
      else parts.at(-1)!.lines.push(line);
    }
    return parts.map(({ section, lines }) => {
      const body = lines.join('\n').trim();
      const words = new Map<string, number>();
      const all = split(`${body} ${section ?? ''}`);
      for (const word of all) words.set(word, (words.get(word) ?? 0) + 1);
      const anchor = section ? `#${section.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s/g, '-')}` : '';
      return { path: slug || 'index', url: `${SITE}${page.url}${anchor}`, page: page.data.title, section, text: body, words, title: new Set(split(`${page.data.title} ${section ?? ''}`)), length: all.length };
    });
  }));
  return pages.flat().filter((part) => part.text);
}

export type Hit = { path: string; url: string; title: string; text: string };

/** Ranks sections by how rare the matching words are, and prefers headings. */
export async function search(query: string, limit = 6): Promise<Hit[]> {
  const list = await (ready ??= sections().catch((error) => { ready = undefined; throw error; }));
  const words = [...new Set(split(query))];
  if (!words.length) return [];
  const average = list.reduce((sum, part) => sum + part.length, 0) / list.length;
  const scored = list.map((part) => {
    let score = 0;
    let found = 0;
    for (const word of words) {
      const count = part.words.get(word) ?? 0;
      if (!count && !part.title.has(word)) continue;
      found += 1;
      const inHow = list.filter((other) => other.words.has(word)).length;
      const rarity = Math.log(1 + (list.length - inHow + 0.5) / (inHow + 0.5));
      score += rarity * ((count * 2.2) / (count + 1.2 * (0.25 + (0.75 * part.length) / average)) + (part.title.has(word) ? 2 : 0));
    }
    return { part, score: score * (found / words.length) };
  });
  const perPage = new Map<string, number>();
  return scored
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .filter(({ part }) => {
      const seen = perPage.get(part.path) ?? 0;
      perPage.set(part.path, seen + 1);
      return seen < 2;
    })
    .slice(0, limit)
    .map(({ part }) => ({
      path: part.path,
      url: part.url,
      title: part.section ? `${part.page}: ${part.section}` : part.page,
      text: part.text.length > 900 ? `${part.text.slice(0, 900).trimEnd()}…` : part.text,
    }));
}
