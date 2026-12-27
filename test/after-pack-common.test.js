// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/after-pack-common.js: placeProgram, which copies a program into the bin folder of the packed app, and keepRelease, which checks a release archive and keeps its program and licence.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { placeProgram, keepRelease } = require('../scripts/after-pack-common');

function contextIn(root, platform) {
  return { electronPlatformName: platform, arch: 1, appOutDir: path.join(root, 'out'), packager: { appInfo: { productFilename: 'Axiboard' } } };
}

function withTempDir(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-common-'));
  try {
    fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('placeProgram copies the program into resources/bin on Linux and Windows, executable', () => {
  withTempDir((root) => {
    const source = path.join(root, 'tool');
    fs.writeFileSync(source, 'program');
    const { dir, dest } = placeProgram(contextIn(root, 'linux'), 'tool', source);
    assert.equal(dir, path.join(root, 'out', 'resources', 'bin'));
    assert.equal(dest, path.join(dir, 'tool'));
    assert.equal(fs.readFileSync(dest, 'utf8'), 'program');
    if (process.platform !== 'win32') assert.equal(fs.statSync(dest).mode & 0o777, 0o755);
    assert.equal(placeProgram(contextIn(root, 'win32'), 'tool.exe', source).dest, path.join(root, 'out', 'resources', 'bin', 'tool.exe'));
  });
});

test('placeProgram puts the program in the Resources of the .app on macOS', () => {
  withTempDir((root) => {
    const source = path.join(root, 'tool');
    fs.writeFileSync(source, 'program');
    const { dir } = placeProgram(contextIn(root, 'darwin'), 'tool', source);
    assert.equal(dir, path.join(root, 'out', 'Axiboard.app', 'Contents', 'Resources', 'bin'));
    assert.ok(fs.existsSync(path.join(dir, 'tool')));
  });
});

/** A tar.gz of a release laid out as the tools' are: tool_1.0.0_os/bin/tool, and a LICENSE when asked. */
function archiveOf(root, { license }) {
  const tree = path.join(root, 'tree');
  fs.mkdirSync(path.join(tree, 'tool_1.0.0', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(tree, 'tool_1.0.0', 'bin', 'tool'), 'program');
  if (license) fs.writeFileSync(path.join(tree, 'tool_1.0.0', 'LICENSE'), 'the licence');
  const file = path.join(root, 'tool.tar.gz');
  assert.equal(spawnSync('/usr/bin/tar', ['-czf', file, '-C', tree, 'tool_1.0.0']).status, 0);
  return fs.readFileSync(file);
}

const sumOf = (archive) => crypto.createHash('sha256').update(archive).digest('hex');

function release(root, archive, extra = {}) {
  return {
    tool: 'tool',
    version: '1.0.0',
    target: { name: 'os_x64', exe: 'tool' },
    asset: 'tool.tar.gz',
    archive,
    want: sumOf(archive),
    dir: path.join(root, 'cache'),
    noLicense: 'no licence in the archive\n',
    ...extra,
  };
}

test('keepRelease keeps the program, executable, and the licence of the archive in the folder', () => {
  withTempDir((root) => {
    const archive = archiveOf(root, { license: true });
    const kept = keepRelease(release(root, archive));
    assert.deepEqual(kept, { bin: path.join(root, 'cache', 'tool'), license: path.join(root, 'cache', 'LICENSE') });
    assert.equal(fs.readFileSync(kept.bin, 'utf8'), 'program');
    assert.equal(fs.readFileSync(kept.license, 'utf8'), 'the licence');
    if (process.platform !== 'win32') assert.equal(fs.statSync(kept.bin).mode & 0o777, 0o755);
    assert.deepEqual(fs.readdirSync(path.join(root, 'cache')).sort(), ['LICENSE', 'tool']);
  });
});

test('keepRelease writes the given text when the archive has no licence', () => {
  withTempDir((root) => {
    const kept = keepRelease(release(root, archiveOf(root, { license: false })));
    assert.equal(fs.readFileSync(kept.license, 'utf8'), 'no licence in the archive\n');
  });
});

test('keepRelease stops on a checksum that does not match, before it unpacks anything', () => {
  withTempDir((root) => {
    const archive = archiveOf(root, { license: true });
    assert.throws(() => keepRelease(release(root, archive, { want: 'f'.repeat(64) })), /tool 1\.0\.0 os_x64: checksum mismatch/);
    assert.equal(fs.existsSync(path.join(root, 'cache')), false);
  });
});

test('keepRelease stops when the archive has no program in a bin folder, and leaves nothing in the folder', () => {
  withTempDir((root) => {
    const archive = archiveOf(root, { license: true });
    assert.throws(() => keepRelease(release(root, archive, { target: { name: 'os_x64', exe: 'other' } })), /the archive has no bin\/other/);
    assert.equal(fs.existsSync(path.join(root, 'cache')), false);
  });
});
