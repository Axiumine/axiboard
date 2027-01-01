// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/install-server.sh with archives made for the test, in a home folder of its own: versions installed one after
// another, the way back, a damaged download and the removal.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../scripts/install-server.sh', import.meta.url));
const ARCH = process.arch === 'arm64' ? 'arm64' : 'x64';

function temp(t) {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-install-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** An archive as pack.mjs lays it out, whose programs print their version, with its checksum. */
function archive(from, version) {
  const name = `Axiboard-Server-${version}-linux-${ARCH}`;
  for (const [file, text] of [
    ['bin/axiboard-server', version],
    ['node/bin/node', `node ${version}`],
  ]) {
    mkdirSync(join(from, name, file, '..'), { recursive: true });
    writeFileSync(join(from, name, file), `#!/bin/sh\necho '${text}'\n`, { mode: 0o755 });
  }
  const made = join(from, `${name}.tar.gz`);
  execFileSync('tar', ['-czf', made, '-C', from, name]); // eslint-disable-line sonarjs/no-os-command-from-path -- tar from the PATH: every Linux has it
  writeFileSync(`${made}.sha256`, `${createHash('sha256').update(readFileSync(made)).digest('hex')}  ${name}.tar.gz\n`);
  return made;
}

function setUp(t) {
  const home = temp(t);
  const from = temp(t);
  const base = join(home, '.local', 'share', 'axiboard-server');
  const sh = (env, args) => spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', env }); // eslint-disable-line sonarjs/no-os-command-from-path -- sh from the PATH: every Linux has it
  const install = (...args) => sh({ ...process.env, HOME: home }, args);
  const installed = (version) => {
    const run = install('--from', archive(from, version));
    assert.equal(run.status, 0, run.stderr);
  };
  const run = (file) => execFileSync(file, [], { encoding: 'utf8' }).trim();
  return { home, from, base, install, installed, run, sh };
}

test('three versions in a row: the paths of the first still answer, as the sessions opened under it ask', (t) => {
  const { home, base, installed, run } = setUp(t);
  for (const version of ['1.0.0', '1.1.0', '1.2.0']) installed(version);
  assert.equal(readlinkSync(join(base, '1.0.0')), 'current');
  assert.equal(run(join(base, '1.0.0', 'node', 'bin', 'node')), 'node 1.2.0');
  assert.equal(lstatSync(join(base, '1.1.0')).isDirectory(), true);
  assert.equal(run(join(home, '.local', 'bin', 'axiboard-server')), '1.2.0');
  // A fourth makes the second a link too, and leaves the first one's as it is.
  installed('1.3.0');
  for (const old of ['1.0.0', '1.1.0']) assert.equal(run(join(base, old, 'node', 'bin', 'node')), 'node 1.3.0');
});

test('a pruned version can be installed again, and the way back leads to the one before', (t) => {
  const { home, base, install, installed, run } = setUp(t);
  for (const version of ['1.0.0', '1.1.0', '1.2.0', '1.0.0']) installed(version);
  assert.equal(lstatSync(join(base, '1.0.0')).isDirectory(), true);
  assert.equal(readlinkSync(join(base, '1.1.0')), 'current');
  assert.equal(run(join(base, '1.1.0', 'node', 'bin', 'node')), 'node 1.0.0');
  assert.equal(install('--back').status, 0);
  assert.equal(run(join(home, '.local', 'bin', 'axiboard-server')), '1.2.0');
});

test('there is no way back from the first, and a damaged archive installs nothing', (t) => {
  const { from, base, install, installed } = setUp(t);
  installed('1.0.0');
  assert.match(install('--back').stderr, /no version installed before/);
  const next = archive(from, '1.1.0');
  appendFileSync(next, 'damage');
  const run = install('--from', next);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /SHA-256/);
  assert.equal(existsSync(join(base, '1.1.0')), false);
  assert.match(install('--version', '../x').stderr, /not a version/);
});

test('the next install takes the folders a killed one left, and no folder of an install that runs', (t) => {
  const { base, installed } = setUp(t);
  installed('1.0.0');
  // A process that is over by now, and one that runs: this one.
  const gone = spawnSync(process.execPath, ['--version']).pid;
  const names = [`.new-${gone}-aB1234`, `.new-${process.pid}-cD5678`, '.new-1TKanU', '.new-9TKold'];
  for (const name of names) mkdirSync(join(base, name));
  const before = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  utimesSync(join(base, '.new-9TKold'), before, before);
  installed('1.1.0');
  assert.deepEqual(
    names.map((name) => existsSync(join(base, name))),
    [false, true, true, false],
  );
});

test('a folder that cannot be removed, as that of an install run with sudo, stops no install', (t) => {
  const { home, from, base, installed, sh } = setUp(t);
  installed('1.0.0');
  const held = join(base, `.new-${spawnSync(process.execPath, ['--version']).pid}-held12`);
  mkdirSync(held);
  // An rm that may not remove that one folder, whoever runs the tests.
  const programs = temp(t);
  writeFileSync(join(programs, 'rm'), '#!/bin/sh\ncase "$*" in *-held12) exit 1 ;; esac\nexec /bin/rm "$@"\n', { mode: 0o755 });
  const run = sh({ ...process.env, HOME: home, PATH: `${programs}:${process.env.PATH}` }, ['--from', archive(from, '1.1.0')]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /Left behind, remove it by hand: .*-held12/);
  assert.equal(existsSync(held), true);
});

test('the removal takes the versions, their links and the command, and nothing of the data', (t) => {
  const { home, base, installed, sh } = setUp(t);
  for (const version of ['1.0.0', '1.1.0', '1.2.0']) installed(version);
  mkdirSync(join(home, '.axiboard'));
  writeFileSync(join(home, '.axiboard', 'axiboard.db'), 'data');
  // As an update that was cut short leaves them.
  mkdirSync(join(base, '.download-cut'));
  mkdirSync(join(base, '.new-1TKanU'));
  mkdirSync(join(base, `.new-${spawnSync(process.execPath, ['--version']).pid}-aB1234`));
  writeFileSync(join(base, 'current.new'), '');
  // Of this test's home alone, whatever data folder the computer's variables name.
  const removal = sh({ HOME: home, PATH: '/usr/bin:/bin' }, ['--uninstall']);
  assert.equal(removal.status, 0);
  // There is no projects folder here: only the data folder is named.
  assert.ok(removal.stdout.includes(`This folder stays: ${join(home, '.axiboard')} (your data).\n`), removal.stdout);
  assert.equal(existsSync(base), false);
  assert.equal(existsSync(join(home, '.local', 'bin', 'axiboard-server')), false);
  assert.equal(readFileSync(join(home, '.axiboard', 'axiboard.db'), 'utf8'), 'data');
});

test('the removal names the folders that stay, and how to end the sessions that go on running', (t) => {
  const { home, installed, sh } = setUp(t);
  const data = join(home, '.axiboard');
  const state = join(home, '.local', 'state', 'herdr-core');
  // Of this test's home alone, whatever the computer has: no herdr-core in the PATH, and no other data folder.
  const uninstall = (more = {}) => {
    installed('1.0.0');
    const removal = sh({ HOME: home, PATH: '/usr/bin:/bin', ...more }, ['--uninstall']);
    assert.equal(removal.status, 0, removal.stderr);
    return removal.stdout;
  };
  const program = (file) => {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, '#!/bin/sh\n', { mode: 0o755 });
    return file;
  };

  // No data folder and no projects folder: none is named.
  const never = uninstall();
  assert.doesNotMatch(never, /stays?:|server stop|still running/);

  const projects = join(home, 'Axiboard');
  mkdirSync(projects);
  const alone = uninstall();
  assert.ok(alone.includes(`This folder stays: ${projects} (your projects).\n`), alone);
  mkdirSync(data);
  const both = uninstall();
  assert.ok(both.includes(`These folders stay: ${data} (your data) and ${projects} (your projects).\n`), both);

  mkdirSync(join(state, 'axiboard'), { recursive: true });
  const without = uninstall();
  assert.ok(without.includes(`The folder ${state} stays: it holds the sessions.`), without);
  assert.match(without, /still running go on: end their programs/);

  program(join(data, 'server', 'hc', '0.1.9', 'herdr-core'));
  const newest = program(join(data, 'server', 'hc', '0.1.23', 'herdr-core'));
  assert.ok(uninstall().includes(`  HC_SESSION=axiboard "${newest}" server stop\n`));

  assert.match(uninstall(), /Not while the Axiboard app is in use on this computer with the same data/);

  // One installed on the computer comes first: where its own installer puts it, in the PATH or not. Another data folder
  // has a session of its own.
  const local = program(join(home, '.local', 'bin', 'herdr-core'));
  assert.ok(uninstall().includes(`  HC_SESSION=axiboard "${local}" server stop\n`));
  const own = program(join(home, 'bin', 'herdr-core'));
  const other = join(home, 'elsewhere');
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- the name the program gives the herdr-core session of a data folder, not a security use
  const session = `axiboard-${createHash('sha1').update(other).digest('hex').slice(0, 8)}`;
  mkdirSync(join(state, session), { recursive: true });
  const elsewhere = uninstall({ PATH: `${join(home, 'bin')}:/usr/bin:/bin`, AXIBOARD_DATA_DIR: `${other}/` });
  assert.ok(elsewhere.includes(`  HC_SESSION=${session} "${own}" server stop\n`), elsewhere);
});
