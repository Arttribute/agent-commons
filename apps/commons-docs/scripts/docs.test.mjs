import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../content/docs');
const files = readdirSync(root, { recursive: true }).map(String).filter((file) => file.endsWith('.mdx'));
const pages = new Map(files.map((file) => {
  const text = readFileSync(join(root, file), 'utf-8');
  const slug = file.replace(/\.mdx$/, '').replace(/(^|\/)index$/, '');
  return [`/docs${slug ? `/${slug}` : ''}`, { file, text }];
}));

/** The same anchors the site makes from headings. */
function anchors(text) {
  const plain = text.replace(/^```[\s\S]*?^```/gm, '');
  return new Set([...plain.matchAll(/^#{2,4} (.+)$/gm)].map(([, heading]) =>
    heading.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`/g, '').toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')));
}

test('every page is in the sidebar and says what it is about', () => {
  const listed = JSON.parse(readFileSync(join(root, 'meta.json'), 'utf-8')).pages;
  for (const { file, text } of pages.values()) {
    assert.ok(listed.includes(file.replace(/\.mdx$/, '')), `${file} is missing from meta.json`);
    assert.match(text, /^---\ntitle: .+\ndescription: .+\n---\n/, `${file} needs a title and a description`);
  }
  for (const item of listed) if (!item.startsWith('---')) assert.ok(files.includes(`${item}.mdx`), `meta.json lists ${item}, which does not exist`);
});

test('links between pages lead somewhere', () => {
  const broken = [];
  for (const { file, text } of pages.values())
    for (const [, url, hash] of text.matchAll(/(?:\]\(|href=")(\/docs[^)#"\s]*)(?:#([^)"\s]*))?/g)) {
      const page = pages.get(url.replace(/\/$/, ''));
      if (!page) broken.push(`${file}: ${url}`);
      else if (hash && !anchors(page.text).has(hash)) broken.push(`${file}: ${url}#${hash}`);
    }
  assert.deepEqual(broken, []);
});

test('the website links to pages and headings that exist', () => {
  const list = readFileSync(join(root, '../../../commons-app/lib/docs.ts'), 'utf-8');
  const links = [...list.matchAll(/^ {2}(\w+): "(\/[^"#]*)(?:#([^"]*))?",$/gm)];
  assert.ok(links.length > 40, 'the list of links could not be read');
  const broken = links.filter(([, , path, hash]) => {
    const page = pages.get(`/docs${path}`);
    return !page || (hash && !anchors(page.text).has(hash));
  });
  assert.deepEqual(broken.map(([line]) => line.trim()), []);
});

test('examples name the key the way our tools save it', () => {
  for (const { file, text } of pages.values())
    assert.doesNotMatch(text, /(?<!AGENT_)COMMONS_API_KEY/, relative(root, file));
});
