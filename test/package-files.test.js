// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What app.asar holds of the checkout, worked out by electron-builder's own code
// from package.json: only what the app reads at run time. electron-builder keeps
// a system's `files` in a list apart from the ones at the top, and adds `**/*` to
// a list with only `!` patterns: the whole checkout was packed, with coverage/.

const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const pkg = require('../package.json');
const appPaths = require(srcPaths.file('src/main/app-paths.ts'));

const REPOSITORY = path.join(__dirname, '..');

// The parts of electron-builder that choose the files, at the version that builds the app.
const builder = createRequire(require.resolve('electron-builder'));
const { doMergeConfigs } = builder('app-builder-lib/out/util/config/config');
const { getMainFileMatchers } = builder('app-builder-lib/out/fileMatcher');
const { computeFileSets } = builder('app-builder-lib/out/util/appFileCopier');
const { expandMacro } = builder('app-builder-lib/out/util/macroExpander');

/** What the app reads from its own folder (src/main/app-paths.ts), and nothing else of these is in it. */
const NEEDED = ['agent-guard.js', 'btw-hook.js', 'out/main/index.js', 'out/renderer/index.html', 'package.json'];
const LEFT_OUT = [
  '.claude/settings.json',
  'AGENTS.md',
  'build/icon-source.svg',
  'companion/package.json',
  'coverage/lcov.info',
  'dist/Axiboard.deb',
  'docs/guide.md',
  'mac/screen/source/main.swift',
  'out/main/index.js.map',
  'scripts/after-pack.js',
  'shared/src/a.ts',
  'src/main/index.ts',
  'test/a.test.js',
  'testing/paths.js',
  'tsconfig.json',
];

/** The icons the windows ask for, of the app and of a test package: in the Linux app only, as the others show the program's. */
const ICONS = ['/opt/Axiboard/axiboard', '/opt/Axiboard-Test/axiboard-test'].map((program) => path.relative(REPOSITORY, appPaths.windowIcon(program)).split(path.sep).join('/'));

function filesUnder(root, folder) {
  return fs
    .readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

/** A checkout with a file of each kind, and the repository's own templates. */
function checkout(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'package-files-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of [...NEEDED, ...LEFT_OUT, ...ICONS]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), '{}');
  }
  fs.cpSync(path.join(REPOSITORY, 'templates'), path.join(root, 'templates'), { recursive: true });
  return root;
}

/** The files of the checkout that go into the app of `system` ('mac', 'win' or 'linux'). */
async function packed(root, system) {
  const config = doMergeConfigs([structuredClone(pkg.build)]);
  const out = path.join(root, 'dist');
  const info = { projectDir: root, buildResourcesDir: 'build', config, isPrepackedAppAsar: false, areNodeModulesHandledExternally: false, debugLogger: { isEnabled: false } };
  const expand = (pattern) => expandMacro(pattern, 'x64', {}, { os: system, '/*': '{,/**/*}' });
  const matchers = getMainFileMatchers(root, path.join(out, 'app'), expand, config[system], { info }, out, false);
  const sets = await computeFileSets(matchers, null, { info }, false);
  const files = sets.flatMap((set) => set.files).filter((file) => fs.statSync(file).isFile());
  return [...new Set(files.map((file) => path.relative(root, file).split(path.sep).join('/')))].sort();
}

for (const system of ['mac', 'win', 'linux']) {
  test(`the app for ${system} holds what it reads at run time, and nothing else of the checkout`, async (t) => {
    const root = checkout(t);
    const templates = filesUnder(root, 'templates');
    assert.ok(templates.includes('templates/feature/template.json'));
    const icons = system === 'linux' ? ICONS : [];
    assert.deepEqual(await packed(root, system), [...NEEDED, ...templates, ...icons].sort());
  });
}
