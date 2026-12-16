// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// action-icons.ts (shared), loaded from its source: the SVG string of an icon.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ACTION_ICONS, actionIconSvg } = require('../shared/src/action-icons.ts');

test('an icon is an svg of the given size with one element per drawing', () => {
  const svg = actionIconSvg('folderSearch', 20);
  assert.match(svg, /^<svg width="20" height="20" viewBox="0 0 24 24" /);
  assert.match(svg, /data-action-icon="folderSearch">/);
  assert.equal(svg.match(/<path /g)?.length, 2);
  assert.equal(svg.match(/<circle cx="17" cy="17" r="3"\/>/g)?.length, 1);
  assert.match(actionIconSvg('newWindow'), /width="14" height="14"/);
});

test('every icon in the table draws', () => {
  for (const name of Object.keys(ACTION_ICONS)) {
    const svg = actionIconSvg(name);
    assert.ok(svg.includes(`data-action-icon="${name}"`));
    assert.equal(svg.split('/>').length - 1, ACTION_ICONS[name].length);
  }
});

test('an unknown icon gives nothing', () => {
  assert.equal(actionIconSvg('nope'), '');
});
