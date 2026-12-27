// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Characterization of the four dual-mode modules of src/common (written on the
// JS versions before the TypeScript port): what each sets on `window` when a
// page loads it as a classic script, and that it is the same API main gets
// through require(). The classic script is the file the page gets: the source
// itself while it is .js, its esbuild transform (types stripped, nothing
// else) once it is .ts, as scripts/build-renderer.mjs writes it to out/renderer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const srcPaths = require('../testing/paths');

function classicScript(name) {
  const file = srcPaths.file(`src/common/${name}.js`);
  const source = fs.readFileSync(file, 'utf8');
  if (!file.endsWith('.ts')) return source;
  return require('esbuild').transformSync(source, { loader: 'ts', sourcefile: file }).code;
}

/** Runs the page's copy in a fresh window: the names it adds, and the window. */
function runInPage(name) {
  const window = {};
  const context = vm.createContext({ window, console, Date, Intl, Math, JSON, Object, Array, String, Number, RegExp, Set, Map, Promise, Buffer });
  vm.runInContext(classicScript(name), context, { filename: `${name}.js` });
  return window;
}

const shape = (api) => Object.fromEntries(Object.entries(api).map(([k, v]) => [k, typeof v]));

test('squad-presets sets its four names on window, the same values main requires', () => {
  const window = runInPage('squad-presets');
  assert.deepEqual(shape(window), { SQUAD_CLIS: 'object', SQUAD_ROLES: 'object', SQUAD_PRESETS: 'object', squadLaunchPlan: 'function' });
  const main = require(srcPaths.file('public/squad-presets'));
  assert.deepEqual(Object.keys(main), Object.keys(window));
  assert.deepEqual(JSON.parse(JSON.stringify([window.SQUAD_CLIS, window.SQUAD_ROLES, window.SQUAD_PRESETS])), JSON.parse(JSON.stringify([main.SQUAD_CLIS, main.SQUAD_ROLES, main.SQUAD_PRESETS])));
  for (const preset of Object.keys(main.SQUAD_PRESETS)) {
    const args = [preset, 'Ship {goal} for {name}', { dev1: 'opencode' }];
    assert.deepEqual(JSON.parse(JSON.stringify(window.squadLaunchPlan(...args))), main.squadLaunchPlan(...args), preset);
  }
  assert.throws(() => window.squadLaunchPlan('nope', 'goal'), /There is no squad preset named "nope"\./);
  assert.throws(() => window.squadLaunchPlan('pair', ' '), /Write the goal of the squad\./);
});

test('schedule-time sets its eleven names on window, and they compute what main computes', () => {
  const window = runInPage('schedule-time');
  assert.deepEqual(shape(window), {
    PRESETS: 'object',
    EVERY_VALUES: 'object',
    WEEKDAYS: 'object',
    cronMatches: 'function',
    dueThisMinute: 'function',
    nextDueAt: 'function',
    missedRun: 'function',
    describeTiming: 'function',
    presetFromCron: 'function',
    describeNextRun: 'function',
    timeOfDay: 'function',
  });
  const main = require(srcPaths.file('public/schedule-time'));
  assert.deepEqual(Object.keys(main), Object.keys(window));
  assert.deepEqual(JSON.parse(JSON.stringify([window.PRESETS, window.EVERY_VALUES, window.WEEKDAYS])), JSON.parse(JSON.stringify([main.PRESETS, main.EVERY_VALUES, main.WEEKDAYS])));
  const at = new Date(2026, 8, 9, 9, 30, 0, 0);
  for (const cron of ['* * * * *', '30 9 * * *', '0 12 * * 1-5', '*/15 * * * *', 'bad']) {
    assert.equal(window.cronMatches(cron, at), main.cronMatches(cron, at), cron);
    assert.equal(window.nextDueAt(cron, at.getTime()), main.nextDueAt(cron, at.getTime()), cron);
    assert.deepEqual(JSON.parse(JSON.stringify(window.presetFromCron(cron) ?? null)), JSON.parse(JSON.stringify(main.presetFromCron(cron) ?? null)), cron);
  }
  const now = at.getTime();
  for (const due of [now + 3600e3, now + 86400e3, now + 3 * 86400e3, now + 20 * 86400e3, NaN]) {
    assert.equal(window.describeNextRun(due, now), main.describeNextRun(due, now));
  }
});

test('new-project-model sets window.NewProjectModel only, the API main requires', () => {
  const window = runInPage('new-project-model');
  assert.deepEqual(Object.keys(window), ['NewProjectModel']);
  const main = require(srcPaths.file('public/new-project-model'));
  assert.deepEqual(shape(window.NewProjectModel), shape(main));
  assert.deepEqual(shape(main), { foundRepos: 'function', envFilesInside: 'function', projectFolders: 'function', uniqueNames: 'function' });
  const names = ['app', 'App', 'api', 'app'];
  assert.deepEqual([...window.NewProjectModel.uniqueNames(names)], main.uniqueNames(names));
  const folder = { path: '/demo', found: [{ path: '/demo/a' }, { path: '/demo/b' }] };
  assert.deepEqual(JSON.parse(JSON.stringify(window.NewProjectModel.foundRepos(folder, [{ path: '/demo/a' }]))), main.foundRepos(folder, [{ path: '/demo/a' }]));
});

test('project-icon sets its nine names on window, the API main requires', () => {
  const window = runInPage('project-icon');
  assert.deepEqual(shape(window), {
    PROJECT_ICON_SIZE: 'number',
    PROJECT_ICON_ACCEPT: 'string',
    iconSourceKind: 'function',
    centerSquare: 'function',
    svgViewBox: 'function',
    squareSvg: 'function',
    makeProjectIcon: 'function',
    projectIconFromBase64: 'function',
    pickProjectIconFile: 'function',
  });
  const main = require(srcPaths.file('public/project-icon'));
  assert.deepEqual(Object.keys(main), Object.keys(window));
  assert.equal(window.PROJECT_ICON_SIZE, main.PROJECT_ICON_SIZE);
  assert.equal(window.PROJECT_ICON_ACCEPT, main.PROJECT_ICON_ACCEPT);
  for (const n of ['logo.png', 'a.JPG', 'b.svg', 'c.gif', '']) assert.deepEqual(window.iconSourceKind(n), main.iconSourceKind(n), n);
  assert.deepEqual(JSON.parse(JSON.stringify(window.centerSquare(300, 200))), main.centerSquare(300, 200));
  const svg = '<svg viewBox="0 0 10 20" width="10" height="20"></svg>';
  assert.deepEqual(JSON.parse(JSON.stringify(window.svgViewBox(svg) ?? null)), JSON.parse(JSON.stringify(main.svgViewBox(svg) ?? null)));
});
