// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/pack/folder.mjs: the folder that runs by itself, made from a Node and a build that are stand-ins.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { appManifest, checkNative, checkSpeech, copyBuild, copyNode, installPackages, loadCheck, NATIVE, prunePackages, writeLauncher, writeUpdater } from '../../scripts/pack/folder.mjs';

function temp(t) {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-pack-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function put(file, text = '') {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const read = (...parts) => readFileSync(join(...parts), 'utf8');

test('the launcher starts the carried Node, and the folder says how it was installed', (t) => {
  const root = temp(t);
  writeLauncher(root);
  assert.equal(read(root, 'install-kind'), 'archive\n');
  assert.equal(statSync(join(root, 'bin', 'axiboard-server')).mode & 0o777, 0o755);
  writeLauncher(root, 'deb');
  assert.equal(read(root, 'install-kind'), 'deb\n');
  // A stand-in for Node that prints what it was given: the launcher finds it beside itself, through a link too.
  put(join(root, 'node', 'bin', 'node'), '#!/bin/sh\necho "$AXIBOARD_SERVER_INSTALL $*"\n');
  execFileSync('chmod', ['755', join(root, 'node', 'bin', 'node')]); // eslint-disable-line sonarjs/no-os-command-from-path -- chmod from the PATH: every Linux has it
  const link = join(temp(t), 'axiboard-server');
  symlinkSync(join(root, 'bin', 'axiboard-server'), link);
  const env = { ...process.env };
  delete env.AXIBOARD_SERVER_INSTALL;
  const said = execFileSync(link, ['--x'], { env, encoding: 'utf8' });
  assert.equal(said, `deb --disable-sigusr1 --experimental-ffi --disable-warning=ExperimentalWarning ${root}/app/dist/out/tui/index.mjs --x\n`);
  assert.match(execFileSync(link, [], { env: { ...env, AXIBOARD_SERVER_INSTALL: 'docker' }, encoding: 'utf8' }), /^docker /);
});

test('the folder carries the installer and what makes it look for releases', (t) => {
  const root = temp(t);
  writeUpdater(root);
  assert.equal(read(root, 'resources', 'install-server.sh'), read(import.meta.dirname, '..', '..', 'scripts', 'install-server.sh'));
  assert.match(read(root, 'resources', 'app-update.yml'), /^# /);
});

test('Node and its licence are copied', (t) => {
  const node = temp(t);
  put(join(node, 'bin', 'node'), 'node');
  put(join(node, 'LICENSE'), 'MIT');
  const root = temp(t);
  copyNode(node, root);
  assert.equal(read(root, 'node', 'bin', 'node'), 'node');
  assert.equal(read(root, 'resources', 'licenses', 'node', 'LICENSE'), 'MIT');
});

test('app/package.json keeps the version and how Node reads the files, without the link to shared/', () => {
  const made = appManifest({ name: 'a', version: '1.2.3', type: 'module', scripts: { test: 'x' }, dependencies: { '@axiboard/shared': 'file:../shared', ws: '1' } });
  assert.deepEqual(made.dependencies, { ws: '1' });
  assert.equal(made.version, '1.2.3');
  assert.equal(made.type, 'module');
  assert.equal(made.scripts, undefined);
  assert.deepEqual(appManifest({ name: 'a' }).dependencies, {});
});

/** A repository of server/ and shared/, and a run of npm that "installs" what a real one would. */
function repository(t, manifest) {
  const repo = temp(t);
  put(join(repo, 'server', 'package.json'), JSON.stringify(manifest));
  put(join(repo, 'server', 'package-lock.json'), '{}');
  put(join(repo, 'shared', 'package.json'), '{}');
  return repo;
}

test('the production packages are installed with the carried Node, and the link to shared/ is taken out', (t) => {
  const repo = repository(t, { name: 's', version: '1.0.0', dependencies: { ws: '1' } });
  const root = join(temp(t), 'root');
  mkdirSync(root);
  const calls = [];
  const run = (file, args, { cwd, env }) => {
    calls.push([file, args, env.PATH]);
    assert.deepEqual(JSON.parse(read(cwd, 'package.json')).allowScripts, { 'better-sqlite3': true, 'node-pty': true });
    assert.equal(existsSync(join(cwd, '..', 'shared', 'package.json')), true);
    put(join(cwd, 'node_modules', 'ws', 'package.json'), '{}');
    put(join(cwd, 'node_modules', '@axiboard', 'shared', 'package.json'), '{}');
  };
  installPackages({ serverDir: join(repo, 'server'), root, nodeDir: '/n', run, env: { PATH: '/usr/bin' } });
  assert.deepEqual(calls, [['/n/bin/node', ['/n/lib/node_modules/npm/bin/npm-cli.js', 'ci', '--omit=dev', '--no-audit', '--no-fund'], '/n/bin:/usr/bin']]);
  assert.deepEqual(readdirSync(join(root, 'app', 'node_modules')), ['ws']);
  assert.equal(JSON.parse(read(root, 'app', 'package.json')).version, '1.0.0');
  assert.deepEqual(readdirSync(dirname(root)), ['root']);
});

test('a failed install leaves no work folder', (t) => {
  const repo = repository(t, { name: 's', version: '1.0.0', allowScripts: { esbuild: true } });
  const root = join(temp(t), 'root');
  mkdirSync(root);
  assert.throws(() => installPackages({ serverDir: join(repo, 'server'), root, nodeDir: join(repo, 'no-node') }));
  assert.deepEqual(readdirSync(dirname(root)), ['root']);
});

test('what only compiles the native packages, other computers’ programs and the developer’s tools are taken out', (t) => {
  const root = temp(t);
  const modules = join(root, 'app', 'node_modules');
  for (const file of [
    'better-sqlite3/deps/sqlite.c',
    'better-sqlite3/prebuilds/linux-x64.node',
    'better-sqlite3/prebuilds/win32-x64.node',
    'node-pty/prebuilds/linux-x64/pty.node',
    'node-pty/prebuilds/darwin-arm64/pty.node',
    'node-pty/build/Release/pty.node',
    'node-pty/build/Release/obj.target/x.o',
    'react-devtools-core/package.json',
  ])
    put(join(modules, file));
  prunePackages(root, 'x64');
  // An app with neither of them has nothing to take out.
  prunePackages(temp(t), 'x64');
  const has = (file) => existsSync(join(modules, file));
  assert.deepEqual([has('better-sqlite3/deps'), has('better-sqlite3/prebuilds/win32-x64.node'), has('node-pty/prebuilds/darwin-arm64'), has('node-pty/build/Release/obj.target'), has('react-devtools-core')], [false, false, false, false, false]);
  assert.deepEqual([has('better-sqlite3/prebuilds/linux-x64.node'), has('node-pty/prebuilds/linux-x64/pty.node'), has('node-pty/build/Release/pty.node')], [true, true, true]);
});

test('the native packages the app has are loaded with its Node', (t) => {
  const root = temp(t);
  const calls = [];
  assert.deepEqual(
    checkNative(root, (...asked) => calls.push(asked)),
    [],
  );
  assert.equal(calls.length, 0);
  mkdirSync(join(root, 'app', 'node_modules', 'node-pty'), { recursive: true });
  assert.deepEqual(
    checkNative(root, (...asked) => calls.push(asked)),
    ['node-pty'],
  );
  assert.equal(calls[0][0], join(root, 'node', 'bin', 'node'));
  assert.match(calls[0][1][1], /spawn/);
  for (const name of NATIVE) assert.ok(loadCheck([name]).includes(name));
  // With the real program: a folder with nothing native runs no Node at all.
  assert.deepEqual(checkNative(temp(t)), []);
});

test('the build is copied, and one that is missing is said', (t) => {
  const dist = temp(t);
  const root = temp(t);
  assert.throws(() => copyBuild(dist, root), /npm run build/);
  put(join(dist, 'out', 'tui', 'index.mjs'), 'ui');
  copyBuild(dist, root);
  assert.equal(read(root, 'app', 'dist', 'out', 'tui', 'index.mjs'), 'ui');
});

const FOLDER_SCRIPT = fileURLToPath(new URL('../../scripts/pack/folder.mjs', import.meta.url));

/** A packed folder whose Node is this one and whose transcribe-cpp is `library`, the code of its module. */
function packed(t, library) {
  const root = temp(t);
  mkdirSync(join(root, 'node', 'bin'), { recursive: true });
  symlinkSync(process.execPath, join(root, 'node', 'bin', 'node'));
  const installed = join(root, 'app', 'node_modules', 'transcribe-cpp');
  put(join(installed, 'package.json'), JSON.stringify({ name: 'transcribe-cpp', type: 'module', exports: { '.': { import: './index.js' } } }));
  put(join(installed, 'index.js'), library);
  return root;
}

const finding = (answer) => `export const getAvailableBackendsAsync = async () => ${answer};\n`;
/** With what it writes kept for the test to read. */
const quiet = (file, args, options) => execFileSync(file, args, { ...options, stdio: 'pipe' });

test('the library of the dictation is asked what it runs on, with no library named by the environment', (t) => {
  const before = process.env.TRANSCRIBE_LIBRARY;
  process.env.TRANSCRIBE_LIBRARY = '/elsewhere/libtranscribe.so';
  t.after(() => {
    if (before === undefined) delete process.env.TRANSCRIBE_LIBRARY;
    else process.env.TRANSCRIBE_LIBRARY = before;
  });
  const asks = `export const getAvailableBackendsAsync = async () => {
    if (process.env.TRANSCRIBE_LIBRARY !== undefined) throw new Error('another library');
    return [{ name: 'CPU' }];
  };\n`;
  assert.equal(checkSpeech(packed(t, asks), quiet), true);
  // An app with no dictation has nothing to load.
  assert.equal(
    checkSpeech(temp(t), () => assert.fail('no Node runs')),
    false,
  );
});

test('a library that does not load, or finds nothing to run on, stops the package', (t) => {
  // By what Node wrote: the error's message holds the code that was run too, with the words of its own error.
  const saying = (words) => (error) => words.test(String(error.stderr));
  const broken = packed(t, finding("Promise.reject(new Error('libggml.so: cannot open shared object file'))"));
  assert.throws(() => checkSpeech(broken, quiet), saying(/Error: libggml\.so: cannot open shared object file/));
  assert.throws(() => checkSpeech(packed(t, finding('[]')), quiet), saying(/Error: transcribe-cpp found nothing to run on/));
});

test('the command line checks the dictation of the folder it is given', (t) => {
  const run = (root) => spawnSync(process.execPath, [FOLDER_SCRIPT, root], { encoding: 'utf8' });
  assert.equal(run(packed(t, finding("[{ name: 'CPU' }]"))).status, 0);
  assert.notEqual(run(packed(t, finding('[]'))).status, 0);
  const none = run(temp(t));
  assert.equal(none.status, 1);
  assert.match(none.stderr, /carries no transcribe-cpp/);
});
