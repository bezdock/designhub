import { describe, expect, it } from 'vitest';
import { type Contract, parseDesign } from '@designhub/format/core';
import { fixtureFiles } from '../src/lib/demo';
import { themeSets } from '../src/lib/model';
import { componentMatrix } from '../src/lib/preview';
import { arcPath, fillOf, isOpenRing, shapeOf } from '../src/lib/shape';

const c = (name: string, anatomy: string[], more: Partial<Contract> = {}) => ({ name, anatomy, states: ['default'], tokens: {}, ...more }) as Contract;

describe('shapeOf', () => {
  it.each([
    ['ring', ['root', 'track', 'arc', 'dot?', 'centre', 'below?']],
    ['bar', ['root', 'band', 'marker']],
    ['bar', ['root', 'track', 'thumb']],
    ['overlay', ['scrim', 'root', 'handle', 'title', 'body', 'actions']],
    ['choices', ['root', 'option']],
    ['choices', ['root', 'tab', 'icon', 'label']],
    ['row', ['root', 'icon?', 'title', 'sub?', 'value?', 'chevron?', 'divider']],
    ['row', ['root', 'leading', 'title', 'trailing?']],
    ['stack', ['root', 'title?', 'body']],
    ['field', ['root', 'label', 'field', 'hint?', 'error?']],
    ['inline', ['root', 'icon?', 'label']],
    ['inline', ['root', 'dot', 'label']],
    ['inline', ['root', 'icon?', 'text', 'action?']],
    ['inline', ['root']],
  ])('%s from %j', (shape, anatomy) => { expect(shapeOf(c('x', anatomy))).toBe(shape); });
});

it('draws a gauge open at the bottom and a progress ring closed', () => {
  expect(isOpenRing(c('dial', ['root', 'track', 'arc']))).toBe(true);
  expect(isOpenRing(c('upload', ['root', 'track', 'arc', 'below?']))).toBe(true);
  expect(isOpenRing(c('upload', ['root', 'track', 'arc']))).toBe(false);
});

it('fills a ring by what its variant is called', () => {
  expect(['empty', 'live', 'progress', 'reached'].map(fillOf)).toEqual([0, 0.3, 0.64, 1]);
  // half of an open ring ends at the top
  expect(arcPath(100, 80, 0.5, true)).toMatch(/ 0 1 100\.00 20\.00$/);
  expect(arcPath(100, 80, 0.25, false)).toMatch(/^M100\.00 20\.00 .* 0 0 1 180\.00 100\.00$/);
});

it('keeps every text style of a part that sets more than one', () => {
  const d = parseDesign(fixtureFiles().files);
  const type = [...themeSets(d)[0]!.set.keys()].filter((n) => /^type\.(heading|body)\.md$/.test(n));
  const cell = componentMatrix(c('dial', ['root', 'arc', 'centre'], { tokens: { 'centre.value': '{type.heading.md}', 'centre.label': '{type.body.md}' } }), themeSets(d)[0]!.set).cell(undefined, 'default');
  expect(type).toHaveLength(2);
  expect(cell.parts.find((p) => p.name === 'centre')!.lines.map((l) => l.name)).toEqual(['value', 'label']);
});
