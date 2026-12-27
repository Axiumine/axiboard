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
  return css
    .split('}')
    .map((chunk) => chunk.split('{'))
    .filter(([selectors = '']) => selectors.split(',').some((one) => one.trim() === selector))
    .map(([, body = '']) => body);
}

describe('the class of the preflight glyphs', () => {
  const factory = sheet('factory.css');
  const style = sheet('style.css');

  test("is not the class of the plan row's mark button, which style.css hides until the row is hovered", () => {
    expect(rulesOf(style, '.fx-mark').some((body) => /opacity:\s*0\b/.test(body))).toBe(true);
    expect(rulesOf(factory, '.fx-mark')).toEqual([]);
  });

  test('has a rule of its own and nothing that hides it', () => {
    expect(rulesOf(factory, '.fx-pf-mark')).toHaveLength(1);
    expect(rulesOf(style, '.fx-pf-mark')).toEqual([]);
  });
});

describe('the width of the Gantt track', () => {
  const factory = sheet('factory.css');
  /** The value a rule gives a property: the text between `property:` and the next `;`. */
  const declared = (selector: string, property: string): string => {
    const body = rulesOf(factory, selector).find((one) => one.includes(`${property}:`)) ?? '';
    const from = body.indexOf(`${property}:`) + property.length + 1;
    return body.slice(from, body.indexOf(';', from)).trim();
  };

  test('the real bars never get a negative width: what the planned slots leave is at least a minimum', () => {
    expect(declared('.fx-gantt-track', '--fx-real')).toBe('max(var(--fx-min-real), calc(100% - var(--fx-slots) * var(--fx-slot)))');
  });

  test('the track is never narrower than that minimum plus the planned slots the view draws (none when no job has one left)', () => {
    expect(declared('.fx-gantt', '--fx-max-slots')).toBe('');
    expect(declared('.fx-gantt-row', 'grid-template-columns')).toBe('var(--fx-name) minmax(calc(var(--fx-min-real) + var(--fx-slots) * var(--fx-slot)), 1fr)');
    expect(declared('.fx-gantt-row', 'min-width')).toBe('calc(var(--fx-name) + var(--fx-min-real) + var(--fx-slots) * var(--fx-slot) + 40px)');
  });
});

describe('the axis of the Gantt', () => {
  test('the real part is at least as wide as five axis labels need, so that the labels of a narrow window do not run into each other', () => {
    const body = rulesOf(sheet('factory.css'), '.fx-gantt').join(';');
    expect(Number(/--fx-min-real:\s*(\d+)px/.exec(body)?.[1])).toBeGreaterThanOrEqual(340);
  });
});

describe('narrow windows and the dark theme', () => {
  const factory = sheet('factory.css');

  test('the text of a setting has a width of its own, so its control wraps under it and it is not squeezed into a few words', () => {
    const rules = rulesOf(factory, '.fx-field .settings-field-info');
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatch(/flex:\s*1 1 220px/);
  });

  test('the areas that scroll have dark scrollbars, not the white track of the system', () => {
    for (const selector of ['.fx-board', '.fx-gantt', '.fx-drawer']) {
      expect(
        rulesOf(factory, selector).some((body) => /scrollbar-color:\s*var\(--axc-plain-ffffff29\) transparent/.test(body)),
        selector,
      ).toBe(true);
    }
  });
});

describe('a name that does not fit', () => {
  const factory = sheet('factory.css');

  test('the model button cuts its name with an ellipsis: the cut is on a block inside the flex button, which cannot cut its own text', () => {
    const body = rulesOf(factory, '.fx-model-button-text').join(';');
    for (const declaration of [/overflow:\s*hidden/, /text-overflow:\s*ellipsis/, /white-space:\s*nowrap/, /min-width:\s*0/]) expect(body).toMatch(declaration);
  });

  test('the model of a run in the drawer is cut the same way', () => {
    const body = rulesOf(factory, '.fx-runs-table .fx-fact-path').join(';');
    for (const declaration of [/overflow:\s*hidden/, /text-overflow:\s*ellipsis/, /white-space:\s*nowrap/, /max-width:\s*\d+px/]) expect(body).toMatch(declaration);
  });
});
