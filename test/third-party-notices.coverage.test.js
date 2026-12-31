// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/third-party-notices.js: the programs the app carries, and the
// command that writes the notices (run with its writes kept off the disk).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { shippedPrograms, main } = require('../scripts/third-party-notices');
const { GH_VERSION } = require('../scripts/after-pack-gh');
const { GLAB_VERSION } = require('../scripts/after-pack-glab');
const { HC_VERSION } = require('../scripts/after-pack-herdr');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'third-party-notices.js');

test('Electron, gh, glab, herdr-core, git-mq and TinyASR are the programs of an app built on Linux or a Mac', () => {
  for (const platform of ['linux', 'darwin']) {
    const programs = shippedPrograms(platform);
    assert.deepEqual(
      programs.map((p) => p.name),
      ['Electron', 'GitHub CLI', 'GitLab CLI', 'herdr-core', 'git-mq', 'TinyASR'],
    );
    assert.equal(programs[1].version, GH_VERSION);
    assert.equal(programs[1].purl, `pkg:github/cli/cli@v${GH_VERSION}`);
    assert.equal(programs[2].version, GLAB_VERSION);
    assert.equal(programs[2].purl, `pkg:gitlab/gitlab-org/cli@v${GLAB_VERSION}`);
    assert.equal(programs[3].purl, `pkg:github/herdrdev/herdr-core@v${HC_VERSION}`);
    assert.match(programs[0].purl, /^pkg:npm\/electron@\d+\.\d+\.\d+/);
  }
});

test('the app built on Windows carries no herdr-core, and the default is the system it is built on', () => {
  assert.deepEqual(
    shippedPrograms('win32').map((p) => p.name),
    ['Electron', 'GitHub CLI', 'GitLab CLI', 'TinyASR'],
  );
  assert.deepEqual(
    shippedPrograms().map((p) => p.name),
    shippedPrograms(process.platform).map((p) => p.name),
  );
});

test('the command says how many components the notices cover and exits 0', () => {
  const said = [];
  assert.equal(main({ build: () => [{}, {}, {}], log: (line) => said.push(line) }), 0);
  assert.deepEqual(said, ['third-party notices: 3 components']);
});

test('a build that fails is said in one line and exits 1', () => {
  const said = [];
  assert.equal(
    main({
      build: () => {
        throw new Error('x.js: no metafile');
      },
      error: (line) => said.push(line),
    }),
    1,
  );
  assert.deepEqual(said, ['x.js: no metafile']);
});

test('run as a command it builds with the files of the repository, writing nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notices-cov-'));
  try {
    const preload = path.join(dir, 'no-writes.cjs');
    fs.writeFileSync(
      preload,
      `
const fs = require('node:fs');
const written = [];
fs.rmSync = () => undefined;
fs.mkdirSync = () => undefined;
fs.writeFileSync = (file) => { written.push(require('node:path').basename(String(file))); };
process.on('exit', () => process.stderr.write('WRITES ' + written.join(',') + '\\n'));
`,
    );
    const result = spawnSync(process.execPath, ['--require', preload, SCRIPT], { encoding: 'utf8' });
    if (result.status === 0) {
      assert.match(result.stdout, /^third-party notices: \d+ components\n$/);
      assert.match(result.stderr, /WRITES .*\.json/);
    } else {
      // Without a bundled out/ the build stops with its reason, on one line.
      assert.equal(result.status, 1);
      assert.match(result.stderr, /no metafile says what is inside|missing|ENOENT/i);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('server/ takes the programs of the desktop app but Electron, and words the notices its own way', () => {
  const { carriedPrograms, decideLicense, describePackages, renderNotices } = require('../scripts/third-party-notices');
  assert.deepEqual(
    carriedPrograms('linux').map((program) => program.name),
    ['GitHub CLI', 'GitLab CLI', 'herdr-core', 'git-mq'],
  );
  assert.equal(decideLicense('x', 'MIT AND LGPL-2.1-or-later', {}, ['LGPL-2.1-or-later']), 'MIT AND LGPL-2.1-or-later');
  assert.throws(() => decideLicense('x', 'MIT AND LGPL-2.1-or-later'), /LGPL-2\.1-or-later is not an accepted licence/);
  const copied = [{ name: 'lib', license: 'LGPL-2.1-or-later', text: 'the text' }];
  const extra = { choices: {}, texts: {}, copied };
  assert.throws(() => describePackages({ appDir: '.', places: [], extra }), /not an accepted licence/);
  const [component] = describePackages({ appDir: '.', places: [], extra: { ...extra, exceptions: { lib: ['LGPL-2.1-or-later'] } } });
  assert.equal(component.used, 'LGPL-2.1-or-later');
  assert.match(renderNotices([component], { productName: 'S', about: ['Its programs.'] }), /S includes[^\n]*\nIts programs\.\n/);
});
