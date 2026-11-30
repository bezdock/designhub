import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { computeStory } from '../src/views/story';

const file = resolve(import.meta.dirname, '../src/views/story.json');

test('landing story.json matches the format library output', () => {
  const story = computeStory();
  if (process.env.UPDATE) writeFileSync(file, `${JSON.stringify(story, null, 2)}\n`);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(story);
});
