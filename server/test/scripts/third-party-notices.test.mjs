// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/third-party-notices.mjs: what goes in the notices of a server made for the test, what stops them, and that
// the packages server/ has now pass.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildNotices, components, main, shippedPrograms } from '../../scripts/third-party-notices.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/third-party-notices.mjs', import.meta.url));
const LGPL = 'GNU LESSER GENERAL PUBLIC LICENSE\n';
const NATIVE = '@opentui/core-linux-x64';

function put(root, file, content) {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
}

/** A package with its licence text, under `root`/node_modules. */
function add(root, name, manifest = {}, text = 'its licence\n') {
  put(root, `node_modules/${name}/package.json`, { name, version: '1.0.0', license: 'MIT', ...manifest });
  put(root, `node_modules/${name}/LICENSE`, text);
}

/**
 * A repository with a server: a package of its own, a developer's one, our shared modules, OpenTUI's native one, a root
 * package inside the bundle, and a native module the bundle loads, with what that needs.
 */
function repository(t) {
  const root = mkdtempSync(join(tmpdir(), 'axiboard-notices-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const server = join(root, 'server');
  add(server, 'own');
  add(server, NATIVE, { license: 'MIT AND LGPL-2.1-or-later' }, LGPL);
  put(server, `node_modules/${NATIVE}/FFMPEG-SOURCE.md`, 'ffmpeg.org\n');
  put(server, `node_modules/${NATIVE}/PATENTS-LIBWEBP`, 'the patents\n');
  put(server, 'package.json', { version: '9.9.9' });
  put(server, 'package-lock.json', {
    packages: {
      '': {},
      '../shared': {},
      'node_modules/own': {},
      [`node_modules/${NATIVE}`]: {},
      'node_modules/developer': { dev: true },
      'node_modules/elsewhere': {},
      'node_modules/@axiboard/shared': { link: true },
    },
  });
  add(root, 'bundled');
  add(root, 'loaded', { dependencies: { needed: '1' }, optionalDependencies: { 'for-another-system': '1' } });
  add(root, 'needed', { dependencies: { loaded: '1' } });
  add(root, '@scope/sub');
  const outputs = {
    'dist/out/main/engine.js': {
      inputs: { '../node_modules/bundled/index.js': {}, '../node_modules/@scope/sub/lib/a.js': {}, '../src/main/main.ts': {}, '../shared/src/a.ts': {} },
      imports: [
        { path: 'loaded/lib/x.js', external: true },
        { path: '@scope/sub', external: true },
        { path: 'electron', external: true },
        { path: 'node:fs', external: true },
        { path: './beside.node', external: true },
        { path: 'not-installed', external: true },
        { path: '@axiboard/shared/a', external: true },
        { path: 'inside', external: false },
      ],
    },
    'dist/out/workers/w.js': { inputs: {} },
  };
  put(server, 'dist/licenses/meta/engine.json', { outputs });
  put(server, 'dist/out/main/engine.js', '');
  put(server, 'dist/out/workers/w.js', '');
  return { root, server, outputs };
}

const names = (list) => list.map((component) => component.name).filter((name) => ['own', NATIVE, 'bundled', 'loaded', 'needed', '@scope/sub', 'developer', 'elsewhere', '@axiboard/shared'].includes(name));

test('the notices cover what server/ installs, bundles and loads, and nothing else of npm', (t) => {
  const { server } = repository(t);
  const covered = buildNotices({ server, programs: [] });
  assert.deepEqual(names(covered).sort(), [NATIVE, '@scope/sub', 'bundled', 'loaded', 'needed', 'own'].sort());
  const notices = readFileSync(join(server, 'dist', 'licenses', 'THIRD-PARTY-NOTICES.txt'), 'utf8');
  assert.match(notices, /^Third-party notices of Axiboard Server\n/);
  assert.match(notices, /--- FFMPEG-SOURCE\.md\n\nffmpeg\.org/);
  assert.match(notices, /--- PATENTS-LIBWEBP\n\nthe patents/);
  const packages = JSON.parse(readFileSync(join(server, 'dist', 'licenses', 'packages.json'), 'utf8'));
  assert.ok(packages.includes('needed@1.0.0'));
  const sbom = JSON.parse(readFileSync(join(server, 'dist', 'licenses', 'sbom.cdx.json'), 'utf8'));
  assert.equal(sbom.metadata.component.version, '9.9.9');
});

test('a script of the build that no metafile describes stops them', (t) => {
  const { server } = repository(t);
  put(server, 'dist/out/other.js', '');
  assert.throws(() => buildNotices({ server, programs: [] }), /dist\/out\/other\.js: no metafile/);
  assert.equal(existsSync(join(server, 'dist', 'licenses', 'sbom.cdx.json')), false);
});

test('a licence that is not accepted stops them, the LGPL too in any package but OpenTUI native', (t) => {
  const { server } = repository(t);
  add(server, 'own', { license: 'LGPL-2.1-or-later' }, LGPL);
  assert.throws(() => components({ server }), /own|LGPL-2\.1-or-later is not an accepted licence/);
});

test("OpenTUI's native package needs the LGPL's text and where the source is", (t) => {
  const { server } = repository(t);
  put(server, `node_modules/${NATIVE}/LICENSE`, 'no lesser licence here\n');
  assert.throws(() => components({ server }), /the LGPL asks for its text/);
  put(server, `node_modules/${NATIVE}/LICENSE`, LGPL);
  rmSync(join(server, 'node_modules', NATIVE, 'FFMPEG-SOURCE.md'));
  assert.throws(() => components({ server }), /FFMPEG-SOURCE\.md/);
});

test('a package is looked for up to the root, and no further when server/ is not under it', (t) => {
  const { server, outputs } = repository(t);
  const metafiles = [{ outputs }];
  assert.ok(!names(components({ server, root: join(tmpdir(), 'not-above'), metafiles })).includes('not-installed'));
});

test('every package server/ installs now has an accepted licence and its text', () => {
  const found = components().map((component) => component.name);
  assert.ok(found.includes('@opentui/core'));
  assert.ok(found.includes('react'));
  // The headless terminal the prompt is read on, and the library of the dictation.
  assert.ok(found.includes('@xterm/headless') && found.includes('transcribe-cpp'));
});

test('the programs of a package of the server are Node and those of the desktop app, without Electron', () => {
  assert.deepEqual(
    shippedPrograms().map((program) => program.name),
    ['Node.js', 'GitHub CLI', 'GitLab CLI', 'herdr-core', 'git-mq', 'TinyASR'],
  );
});

test('main says how many components there are, or why there are none', () => {
  const said = [];
  const out = (line) => said.push(line);
  assert.equal(main({ build: () => [{}, {}], out }), 0);
  const failing = (error) => () => {
    throw error;
  };
  assert.equal(main({ build: failing(new Error('no text')), err: out }), 1);
  assert.equal(main({ build: failing('plain'), err: out }), 1);
  assert.deepEqual(said, ['third-party notices: 2 components', 'no text', 'plain']);
});

test('the command line writes the notices of the folder it is given', (t) => {
  const { server } = repository(t);
  const run = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, server], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^third-party notices: \d+ components/);
});
