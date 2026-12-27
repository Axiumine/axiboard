// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/build-main.mjs as a command, against a stub of esbuild that tells
// the test what it was asked to build (the real bundling is the build's own
// job): the entry points, the externals, the rule against Node built-ins in
// the preload, and the metafiles it writes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runScript } = require('../testing/script-runner');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'build-main.mjs');

const ESBUILD = `
export async function build(options) {
  const entries = Object.entries(options.entryPoints);
  process.stdout.write('BUILD ' + JSON.stringify({ entries, outdir: options.outdir, packages: options.packages ?? null, external: options.external, define: options.define ?? null }) + '\\n');
  for (const plugin of options.plugins ?? []) {
    const handlers = [];
    plugin.setup({ onResolve: (filter, handler) => handlers.push([filter, handler]) });
    for (const [filter, handler] of handlers) {
      for (const request of ['node:fs', 'path', 'electron', './local']) {
        process.stdout.write('RESOLVE ' + plugin.name + ' ' + request + ' ' + filter.filter.test(request) + ' ' + JSON.stringify(handler({ path: request }) ?? null) + '\\n');
      }
    }
  }
  const first = entries[0][0];
  return { metafile: { outputs: { ['out/' + first + '.js']: {}, ['out/' + first + '.js.map']: {} } } };
}
`;

const entriesOf = (stdout) =>
  stdout
    .split('\n')
    .filter((line) => line.startsWith('BUILD '))
    .map((line) => JSON.parse(line.slice(6)));

test('the main process, the hooks, the bridge and every worker are built, then the preload, and the metafiles are written', () => {
  const run = runScript({ script: SCRIPT, stubs: { esbuild: ESBUILD } });
  assert.equal(run.status, 0, run.stderr);
  const [main, preload] = entriesOf(run.stdout);
  const workers = fs
    .readdirSync(path.join(ROOT, 'src', 'workers'))
    .filter((f) => /\.(ts|js)$/.test(f))
    .map((f) => f.replace(/\.(ts|js)$/, ''));
  assert.deepEqual(
    main.entries.map(([name]) => name),
    ['main/index', 'main/agent-guard', 'main/ide-bridge', ...workers.map((w) => `workers/${w}`)],
  );
  assert.ok(main.entries.every(([, file]) => /^src[\\/](main|workers)[\\/].+\.ts$/.test(file)));
  assert.deepEqual([main.outdir, main.packages, main.external], ['out', 'external', ['electron', 'original-fs']]);
  assert.deepEqual(preload.entries, [['preload/index', path.join('src', 'preload', 'index.ts')]]);
  assert.deepEqual(preload.external, ['electron']);
  assert.deepEqual(
    run.writes.map((w) => path.basename(w.file)),
    ['main.json', 'preload.json'],
  );
  assert.ok(run.writes.every((w) => path.dirname(w.file).endsWith(path.join('build', 'licenses', 'meta'))));
  assert.deepEqual(Object.keys(JSON.parse(run.writes[0].text).outputs), ['out/main/index.js', 'out/main/index.js.map']);
  assert.match(run.stdout, /\nbuild-main: out\/main\/index\.js, out\/preload\/index\.js\n$/);
});

test('the preload may load electron only: a Node built-in is an error, anything else is left to esbuild', () => {
  const run = runScript({ script: SCRIPT, stubs: { esbuild: ESBUILD } });
  const resolves = run.stdout.split('\n').filter((line) => line.startsWith('RESOLVE '));
  assert.equal(resolves.length, 4);
  assert.match(resolves[0], /^RESOLVE no-node-builtins node:fs true \{"errors":\[\{"text":"the preload runs sandboxed: it cannot load 'node:fs' \(only 'electron'\)"}]}$/);
  assert.match(resolves[1], /^RESOLVE no-node-builtins path true \{"errors":/);
  assert.equal(resolves[2], 'RESOLVE no-node-builtins electron true null');
  assert.equal(resolves[3], 'RESOLVE no-node-builtins ./local true null');
});

test('an entry is found as .ts, or as .js when there is no .ts, and a missing one stops the build', () => {
  const only = (hide, show) => `
const fs = require('node:fs');
const exists = fs.existsSync;
fs.existsSync = (file) => {
  const name = String(file);
  if (${JSON.stringify(hide)}.some((h) => name.endsWith(h))) return false;
  if (${JSON.stringify(show)}.some((s) => name.endsWith(s))) return true;
  return exists(file);
};
`;
  const js = runScript({ script: SCRIPT, stubs: { esbuild: ESBUILD }, preload: only(['src/main/ide-bridge.ts'], ['src/main/ide-bridge.js']) });
  assert.equal(js.status, 0, js.stderr);
  assert.deepEqual(
    entriesOf(js.stdout)[0].entries.find(([name]) => name === 'main/ide-bridge'),
    ['main/ide-bridge', path.join('src', 'main', 'ide-bridge.js')],
  );
  const none = runScript({ script: SCRIPT, stubs: { esbuild: ESBUILD }, preload: only(['src/preload/index.ts', 'src/preload/index.js'], []) });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /build-main: no src\/preload\/index\.ts or \.js/);
  assert.deepEqual(none.writes, []);
});

test('the main bundle carries whether the release workflow made it, as a constant: only AXIBOARD_RELEASE_BUILD=1 at build time says yes', () => {
  const defineOf = (value) => entriesOf(runScript({ script: SCRIPT, stubs: { esbuild: ESBUILD }, env: { AXIBOARD_RELEASE_BUILD: value } }).stdout);
  assert.deepEqual(
    defineOf('1').map((build) => build.define),
    [{ __AXIBOARD_RELEASE_BUILD__: 'true' }, null],
  );
  for (const other of [undefined, '', '0', 'true', 'yes']) {
    assert.deepEqual(
      defineOf(other).map((build) => build.define),
      [{ __AXIBOARD_RELEASE_BUILD__: 'false' }, null],
      String(other),
    );
  }
});
