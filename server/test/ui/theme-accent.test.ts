// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The accent colour of Settings on the default look, read on its backgrounds also with 256 and 16 colours; and the theme
// with no colours for code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ansi256IndexToRgb } from '@opentui/core';
import { contrastRatio, toHex } from '@axiboard/shared/app-themes-color';
import { ACCENT_DEFAULT, ACCENT_PRESETS } from '@axiboard/shared/settings-model';
import { plainCode, themeOf } from '../../src/ui/theme';

test('the accent paints the default look alone', () => {
  const plain = themeOf('axiboard');
  assert.equal(themeOf('axiboard', 'dark', ACCENT_DEFAULT), plain);
  assert.equal(themeOf('axiboard', 'dark', 'teal'), plain);
  assert.equal(themeOf('axiboard', 'dark', null), plain);
  const teal = themeOf('axiboard', 'dark', '#2fc4b2');
  assert.deepEqual([teal.accent, teal.terminal.cursor, teal.id], ['#2fc4b2', '#2fc4b2', plain.id]);
  assert.notEqual(teal.selected, plain.selected);
  assert.equal(themeOf(undefined, 'dark', '#2fc4b2'), teal);
  assert.equal(themeOf('dracula', 'dark', '#2fc4b2'), themeOf('dracula'));
  assert.equal(themeOf('axiboard', 'light', '#2fc4b2').id, 'light-modern');
});

/** The nearest of the first `count` colours a terminal has, as one with no true colour shows `color`. */
function nearest(color: string, count: number): string {
  const channels = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  let best = { distance: Number.POSITIVE_INFINITY, color: '' };
  for (let index = 0; index < count; index += 1) {
    const [red, green, blue] = ansi256IndexToRgb(index);
    const distance = [red, green, blue].reduce((sum, value, at) => sum + (value - (channels[at] ?? 0)) ** 2, 0);
    if (distance < best.distance) best = { distance, color: toHex({ r: red, g: green, b: blue, a: 1 }) };
  }
  return best.color;
}

const CHOSEN = [...ACCENT_PRESETS.map(({ color }) => color), '#000000', '#ffffff', '#000080', '#800000', '#0000ff', '#ffff00', '#111118'].filter((color) => color !== ACCENT_DEFAULT);

test('any accent reads on the backgrounds, dark and light, also with 256 and 16 colours', () => {
  for (const background of ['dark', 'light'] as const) {
    for (const color of CHOSEN) {
      const theme = themeOf('axiboard', background, color);
      // The selected row: its words, and on the dark look the dimmed ones beside them.
      assert.ok(contrastRatio(theme.selectedText, theme.selected) >= 4.5, `${color}, ${background}, selected row`);
      if (theme.dark) assert.ok(contrastRatio(theme.muted, theme.selected) >= 3, `${color}, dimmed on the selected row`);
      for (const back of [theme.background, theme.surface, theme.raised]) {
        const said = `${color} on ${back}, ${background}`;
        assert.ok(contrastRatio(theme.accent, back) >= 4.5, said);
        for (const count of [16, 256]) assert.ok(contrastRatio(nearest(theme.accent, count), nearest(back, count)) >= 3, `${said}, ${count}`);
      }
    }
  }
});

test('with no highlighting, code takes the colour of the text', () => {
  const theme = themeOf('axiboard');
  const plain = plainCode(theme);
  assert.ok(Object.values(plain.syntax).every((color) => color === theme.text));
  assert.equal(plain.accent, theme.accent);
  assert.equal(plainCode(theme), plain);
});
