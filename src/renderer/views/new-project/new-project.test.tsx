// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// slugifyClient and pathBasename of the New project dialog against what legacy
// projects-view.js gave for the same inputs (golden captured by
// testing/golden/r16/new-project.capture.test.ts).
import { describe, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathBasename, slugifyClient } from './new-project-controller';

const GOLDEN = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__/new-project-slugify.json');

describe('slugifyClient', () => {
  test('gives what legacy gave', () => {
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as { cases: Array<{ input: unknown; slug: string }> };
    expect(golden.cases.length).toBeGreaterThan(10);
    for (const { input, slug } of golden.cases) {
      expect(slugifyClient(input === '[undefined]' ? undefined : input), JSON.stringify(input)).toBe(slug);
    }
  });
});

describe('pathBasename', () => {
  test.each([
    ['/work/demo/shop', 'shop'],
    ['C:\\work\\demo\\shop\\', 'shop'],
    ['/', '/'],
    ['', ''],
    ['name', 'name'],
  ])('%s', (input, expected) => {
    expect(pathBasename(input)).toBe(expected);
  });
});
