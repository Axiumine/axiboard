// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

/** The text of a stylesheet without its comments. */
function withoutComments(css: string): string {
  const open = css.indexOf('/*');
  if (open < 0) return css;
  return css.slice(0, open) + withoutComments(css.slice(css.indexOf('*/', open) + 2));
}

const sheet = (name: string): string => withoutComments(readFileSync(resolve(process.cwd(), 'src/renderer/legacy', name), 'utf8'));

/** The declarations of every rule whose selector list holds exactly `selector`. */
function rulesOf(css: string, selector: string): string[] {
  return css.split('}').map(chunk => chunk.split('{'))
    .filter(([selectors = '']) => selectors.split(',').some(one => one.trim() === selector))
    .map(([, body = '']) => body);
}

describe('the class of the preflight glyphs', () => {
  const factory = sheet('factory.css');
  const style = sheet('style.css');

  test('is not the class of the plan row\'s mark button, which style.css hides until the row is hovered', () => {
    expect(rulesOf(style, '.fx-mark').some(body => /opacity:\s*0\b/.test(body))).toBe(true);
    expect(rulesOf(factory, '.fx-mark')).toEqual([]);
  });

  test('has a rule of its own and nothing that hides it', () => {
    expect(rulesOf(factory, '.fx-pf-mark')).toHaveLength(1);
    expect(rulesOf(style, '.fx-pf-mark')).toEqual([]);
  });
});
