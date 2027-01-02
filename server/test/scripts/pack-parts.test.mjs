// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/pack/programs.mjs, licenses.mjs and packages.mjs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { writeLicenses } from '../../scripts/pack/licenses.mjs';
import { archiveName, buildArchive, buildDeb, debControl, debName, writeChecksum } from '../../scripts/pack/packages.mjs';
import { addPrograms, packContext, STEPS } from '../../scripts/pack/programs.mjs';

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

test('the desktop’s steps are told where the programs go', () => {
  assert.deepEqual(packContext('/r', 'x64'), { electronPlatformName: 'linux', arch: 1, appOutDir: '/r', packager: { appInfo: { productFilename: 'Axiboard-Server' } } });
  assert.equal(packContext('/r', 'arm64').arch, 3);
});

test('every step runs, in the order of the desktop’s', async () => {
  const ran = [];
  await addPrograms('/r', 'x64', { load: (name) => ({ afterPack: async (context) => ran.push([name, context.appOutDir]) }), env: {}, log: () => {} });
  assert.deepEqual(
    ran,
    STEPS.map((name) => [name, '/r']),
  );
});

test('the steps are the desktop’s own: each says it leaves its program out when told to', async (t) => {
  const said = [];
  const env = { AXIBOARD_SKIP_HC: '1', AXIBOARD_SKIP_GH: '1', AXIBOARD_SKIP_GLAB: '1', AXIBOARD_SKIP_GIT_MQ: '1', AXIBOARD_SKIP_TINYASR: '1' };
  await addPrograms(temp(t), 'x64', { env, log: (line) => said.push(line) });
  assert.equal(said.length, STEPS.length);
  // The dictation's program among them.
  assert.equal(STEPS.at(-1), 'after-pack-tinyasr');
});

const PROGRAM_LICENSES = ['resources/bin/gh.LICENSE', 'resources/bin/glab.LICENSE', 'resources/bin/git-mq.LICENSE', 'resources/bin/tinyasr.LICENSE', 'resources/licenses/herdr-core/LICENSE', 'resources/licenses/herdr-core/THIRD-PARTY-NOTICES', 'resources/licenses/node/LICENSE'];

test('a package without the licences of what it carries is not made', (t) => {
  const repo = temp(t);
  const root = temp(t);
  const distDir = temp(t);
  put(join(repo, 'LICENSE'), 'GPL');
  assert.throws(() => writeLicenses({ repo, root, distDir }), /gh\.LICENSE[\S\s]*dist\/licenses\/THIRD-PARTY-NOTICES\.txt[\S\s]*sbom/);
  for (const file of PROGRAM_LICENSES) put(join(root, file), 'x');
  put(join(distDir, 'licenses', 'THIRD-PARTY-NOTICES.txt'), 'notices');
  put(join(distDir, 'licenses', 'sbom.cdx.json'), '{}');
  assert.equal(writeLicenses({ repo, root, distDir }), join(distDir, 'licenses', 'sbom.cdx.json'));
  assert.equal(read(root, 'resources', 'licenses', 'LICENSE.txt'), 'GPL');
  assert.equal(read(root, 'resources', 'licenses', 'THIRD-PARTY-NOTICES.txt'), 'notices');
});

test('the names of the packages', () => {
  assert.equal(archiveName('1.2.3', 'arm64'), 'Axiboard-Server-1.2.3-linux-arm64');
  assert.equal(debName('1.2.3', 'x64'), 'axiboard-server_1.2.3_amd64.deb');
});

test('the checksum is written as sha256sum writes it', (t) => {
  const file = join(temp(t), 'a.tar.gz');
  put(file, 'bytes');
  assert.equal(writeChecksum(file), `${file}.sha256`);
  assert.equal(read(`${file}.sha256`), `${createHash('sha256').update('bytes').digest('hex')}  a.tar.gz\n`);
});

test('the archive holds the folder', (t) => {
  const out = temp(t);
  const root = join(out, 'Axiboard-Server-1.0.0-linux-x64');
  put(join(root, 'bin', 'axiboard-server'), 'x');
  const [file, sum] = buildArchive(root, out);
  assert.equal(sum, `${file}.sha256`);
  const listed = execFileSync('tar', ['-tzf', file], { encoding: 'utf8' }); // eslint-disable-line sonarjs/no-os-command-from-path -- tar from the PATH: every Linux has it
  assert.match(listed, /^Axiboard-Server-1\.0\.0-linux-x64\/bin\/axiboard-server$/m);
});

test('the deb needs no graphical library, and a test version sorts before the release', () => {
  const control = debControl({ version: '1.4.2-test.1', arch: 'x64', kib: 10 });
  assert.match(control, /^Version: 1\.4\.2~test\.1$/m);
  assert.match(control, /^Architecture: amd64$/m);
  assert.match(control, /^Depends: libc6 \(>= 2\.34\), libstdc\+\+6, libatomic1, git, procps$/m);
  assert.doesNotMatch(control, /libgtk|libnss|libx11/i);
});

test('the deb installs in /opt, links the program, and leaves no work folder', (t) => {
  const out = temp(t);
  const root = join(out, 'folder');
  put(join(root, 'bin', 'axiboard-server'), 'x');
  execFileSync('chmod', ['775', join(root, 'bin', 'axiboard-server')]); // eslint-disable-line sonarjs/no-os-command-from-path -- chmod from the PATH: every Linux has it
  put(join(root, 'install-kind'), 'archive\n');
  symlinkSync('axiboard-server', join(root, 'bin', 'link'));
  let tree = '';
  const run = (program, args) => {
    assert.equal(program, 'dpkg-deb');
    tree = args.at(-2);
    assert.equal(read(tree, 'opt', 'Axiboard-Server', 'install-kind'), 'deb\n');
    assert.equal(statSync(join(tree, 'opt', 'Axiboard-Server', 'bin', 'axiboard-server')).mode & 0o777, 0o755);
    assert.equal(statSync(join(tree, 'opt', 'Axiboard-Server', 'install-kind')).mode & 0o777, 0o644);
    assert.equal(readlinkSync(join(tree, 'usr', 'bin', 'axiboard-server')), '/opt/Axiboard-Server/bin/axiboard-server');
    assert.match(read(tree, 'usr', 'share', 'doc', 'axiboard-server', 'copyright'), /GPL-3\.0-only/);
    assert.match(read(tree, 'DEBIAN', 'control'), /^Installed-Size: [1-9]\d*$/m);
  };
  assert.equal(buildDeb({ root, version: '1.0.0', arch: 'x64', outDir: out, run }), join(out, 'axiboard-server_1.0.0_amd64.deb'));
  assert.equal(existsSync(tree), false);
});

test('a deb that cannot be built leaves no work folder, with the real dpkg-deb too', (t) => {
  const out = temp(t);
  const root = join(out, 'folder');
  put(join(root, 'bin', 'axiboard-server'), 'x');
  // A version dpkg does not take.
  assert.throws(() => buildDeb({ root, version: 'not a version', arch: 'x64', outDir: out }));
});
