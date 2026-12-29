// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/install-server.sh with archives made for the test, in a home folder of its own: versions installed one after
// another, the way back, a damaged download and the removal.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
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
  const install = (...args) => spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, HOME: home } }); // eslint-disable-line sonarjs/no-os-command-from-path -- sh from the PATH: every Linux has it
  const installed = (version) => {
    const run = install('--from', archive(from, version));
    assert.equal(run.status, 0, run.stderr);
  };
  const run = (file) => execFileSync(file, [], { encoding: 'utf8' }).trim();
  return { home, from, base, install, installed, run };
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

test('the removal takes the versions, their links and the command, and nothing of the data', (t) => {
  const { home, base, install, installed } = setUp(t);
  for (const version of ['1.0.0', '1.1.0', '1.2.0']) installed(version);
  mkdirSync(join(home, '.axiboard'));
  writeFileSync(join(home, '.axiboard', 'axiboard.db'), 'data');
  assert.equal(install('--uninstall').status, 0);
  assert.equal(existsSync(base), false);
  assert.equal(existsSync(join(home, '.local', 'bin', 'axiboard-server')), false);
  assert.equal(readFileSync(join(home, '.axiboard', 'axiboard.db'), 'utf8'), 'data');
});
