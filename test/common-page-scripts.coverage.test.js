// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page side of the dual-mode modules of src/common, run from their own files (test/common-classic-scripts.test.js
// runs a transformed copy in a vm context, which a coverage run does not count for the source).
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { loadAsPageScript } = require('../testing/load-page-script');

const file = (name) => srcPaths.file(`src/common/${name}`);
const names = (object) => Object.keys(object).sort();

test('new-project-model puts its four names on the page window', () => {
  const window = {};
  const added = loadAsPageScript(file('new-project-model.ts'), { window });
  assert.deepEqual(names(added), ['NewProjectModel']);
  assert.deepEqual(names(window.NewProjectModel), ['envFilesInside', 'foundRepos', 'projectFolders', 'uniqueNames']);
  assert.deepEqual(window.NewProjectModel.uniqueNames(['core', 'Core']), ['core', 'Core-2']);
});

test('new-project-model without a window uses globalThis, and leaves nothing behind', () => {
  const added = loadAsPageScript(file('new-project-model.ts'));
  assert.deepEqual(names(added), ['NewProjectModel']);
  assert.equal('NewProjectModel' in globalThis, false);
});

test('squad-presets puts its four names on the page window, or on globalThis without one', () => {
  const window = {};
  assert.deepEqual(names(loadAsPageScript(file('squad-presets.ts'), { window })), ['SQUAD_CLIS', 'SQUAD_PRESETS', 'SQUAD_ROLES', 'squadLaunchPlan']);
  assert.equal(typeof window.squadLaunchPlan, 'function');
  assert.deepEqual(names(loadAsPageScript(file('squad-presets.ts'))), ['SQUAD_CLIS', 'SQUAD_PRESETS', 'SQUAD_ROLES', 'squadLaunchPlan']);
  assert.equal('SQUAD_CLIS' in globalThis, false);
});

test('schedule-time puts its eleven names on the page window, or on globalThis without one', () => {
  const window = {};
  const added = loadAsPageScript(file('schedule-time.ts'), { window });
  assert.equal(names(added).length, 11);
  assert.equal(window.cronMatches('* * * * *', new Date(2026, 8, 9, 9, 30)), true);
  assert.equal(names(loadAsPageScript(file('schedule-time.ts'))).length, 11);
  assert.equal('cronMatches' in globalThis, false);
});

test('project-icon puts its nine names on the page window, or on globalThis without one', () => {
  const window = {};
  const added = loadAsPageScript(file('project-icon.ts'), { window });
  assert.deepEqual(names(added), [
    'PROJECT_ICON_ACCEPT', 'PROJECT_ICON_SIZE', 'centerSquare', 'iconSourceKind', 'makeProjectIcon', 'pickProjectIconFile',
    'projectIconFromBase64', 'squareSvg', 'svgViewBox',
  ]);
  assert.equal(window.PROJECT_ICON_SIZE, 256);
  assert.equal(names(loadAsPageScript(file('project-icon.ts'))).length, 9);
  assert.equal('PROJECT_ICON_SIZE' in globalThis, false);
});
