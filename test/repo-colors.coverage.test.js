// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The TypeScript source of repo-colors, loaded as it is (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const { REPO_COLORS, repoColorMap, repoColor } = require('../shared/src/repo-colors.ts');

test('the same path always gets the same color', () => {
  assert.deepEqual(repoColorMap(['/a/one']), repoColorMap(['/a/one']));
  assert.ok(REPO_COLORS.includes(repoColorMap(['/a/one'])['/a/one']));
});

test('paths that hash to the same slot take the next free color, so each is different', () => {
  const paths = REPO_COLORS.map((_, i) => `/repo/${i}`);
  const map = repoColorMap(paths);
  assert.equal(new Set(Object.values(map)).size, REPO_COLORS.length);
  assert.deepEqual(Object.keys(map), paths);
});

test('past the palette size the colors come round again instead of looping for a free slot', () => {
  const paths = Array.from({ length: REPO_COLORS.length + 3 }, (_, i) => `/repo/${i}`);
  const map = repoColorMap(paths);
  assert.equal(Object.keys(map).length, paths.length);
  for (const color of Object.values(map)) assert.ok(REPO_COLORS.includes(color));
});

test('an empty path, a repeated path and a missing list are skipped', () => {
  assert.deepEqual(repoColorMap(['', '/a', '/a']), { '/a': repoColorMap(['/a'])['/a'] });
  assert.deepEqual(repoColorMap(undefined), {});
  assert.deepEqual(repoColorMap([]), {});
});

test('repoColor gives the color the map gave, or the path\'s own hash when it is not one of the paths', () => {
  const paths = ['/a', '/b'];
  assert.equal(repoColor(paths, '/b'), repoColorMap(paths)['/b']);
  assert.equal(repoColor([], '/solo'), repoColorMap(['/solo'])['/solo']);
  assert.ok(REPO_COLORS.includes(repoColor(paths, '/elsewhere')));
  assert.ok(REPO_COLORS.includes(repoColor(paths, undefined)), 'no path at all hashes the empty text');
});
