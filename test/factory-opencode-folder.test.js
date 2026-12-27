// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-folder.ts: the links that leave a judge's folder and the files that look like secrets, found before a run.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { isSecretName, scanFolder } = require(srcPaths.file('factory/opencode-folder'));

/** A directory tree as a fake io: `tree` maps a folder to its entries ('d:name', 'l:name' or 'f:name'), `links` a link to its real path. */
function fakeIo(tree, links = {}, unreadable = []) {
  return {
    readdir(dir) {
      if (unreadable.includes(dir)) throw new Error('EACCES');
      return (tree[dir] ?? []).map((spec) => ({
        name: spec.slice(2),
        isDirectory: () => spec.startsWith('d:'),
        isSymbolicLink: () => spec.startsWith('l:'),
      }));
    },
    realpath: (file) => (file in links ? links[file] : file),
  };
}

test('secret-like names: env files, keys and token files, but not a template', () => {
  for (const name of ['.env', '.env.local', 'prod.env', 'server.pem', 'a.p12', 'b.pfx', 'id_rsa', 'id_ed25519', 'id_rsa.pub', '.npmrc', '.netrc', '.pypirc', '.git-credentials', 'credentials.json', '.ENV', 'Prod.Env', 'server.PEM', 'Credentials.json', 'server.key', 'app.keystore', 'release.JKS', '.envrc']) {
    assert.equal(isSecretName(name), true, name);
  }
  for (const name of ['.env.example', '.env.sample', 'x.env.template', '.ENV.EXAMPLE', 'keys.ts', 'key', 'main.ts', 'environment.md', 'envelope']) assert.equal(isSecretName(name), false, name);
});

test('links that leave the folder are found, in any depth; links that stay, or go to a folder the judge was given, are not', () => {
  const io = fakeIo(
    {
      '/work': ['f:a.txt', 'l:out', 'l:in', 'd:sub', 'l:job', 'l:dangling'],
      '/work/sub': ['l:deep', 'f:.env', 'f:.env.example', 'd:node_modules', 'd:.git'],
      '/work/sub/node_modules': ['l:never'],
    },
    {
      '/work/out': '/elsewhere/secret',
      '/work/in': '/work/a.txt',
      '/work/sub/deep': '/home/me/.ssh',
      '/work/job': '/jobs/j1/item.md',
      '/work/dangling': null,
      '/work/sub/node_modules/never': '/x',
    },
  );
  const scan = scanFolder('/work', ['/jobs/j1'], io);
  assert.deepEqual(scan, { links: ['out', 'sub/deep'], secrets: ['sub/.env'], tooBig: false });
});

test('the folder itself may be reached through a link (/tmp on macOS): its own real path is the root', () => {
  const io = fakeIo({ '/tmp/work': ['l:inside'] }, { '/tmp/work': '/private/tmp/work', '/tmp/work/inside': '/private/tmp/work/a' });
  assert.deepEqual(scanFolder('/tmp/work', [], io).links, []);
});

test('a folder that cannot be listed counts as empty, and one that cannot be resolved stands for itself', () => {
  const io = fakeIo({ '/work': ['d:locked', 'f:x'] }, { '/work': null, '/given': null }, ['/work/locked']);
  assert.deepEqual(scanFolder('/work', ['/given'], io), { links: [], secrets: [], tooBig: false });
});

test('a folder with more entries than the scan reads is too big', () => {
  const many = Array.from({ length: 200_001 }, (_, index) => `f:f${index}`);
  const scan = scanFolder('/work', [], fakeIo({ '/work': many, '/work/x': [] }));
  assert.equal(scan.tooBig, true);
});

test('against the real file system: a link to a file and to a folder outside, a link inside, a secret file', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-folder-'));
  try {
    const work = path.join(base, 'work');
    const outside = path.join(base, 'outside');
    const jobs = path.join(base, 'jobs');
    for (const dir of [work, outside, jobs, path.join(work, 'sub')]) fs.mkdirSync(dir);
    fs.writeFileSync(path.join(outside, 'o.txt'), 'x');
    fs.writeFileSync(path.join(work, 'a.txt'), 'x');
    fs.writeFileSync(path.join(work, '.env'), 'X=1');
    fs.symlinkSync(path.join('..', 'outside', 'o.txt'), path.join(work, 'link.txt'));
    fs.symlinkSync(outside, path.join(work, 'sub', 'dir'));
    fs.symlinkSync('a.txt', path.join(work, 'same.txt'));
    fs.symlinkSync(jobs, path.join(work, 'jobs'));
    fs.symlinkSync(path.join(base, 'missing'), path.join(work, 'dangling'));
    const scan = scanFolder(work, [jobs]);
    assert.deepEqual([...scan.links].sort(), ['link.txt', 'sub/dir']);
    assert.deepEqual(scan.secrets, ['.env']);
    assert.equal(scanFolder(path.join(base, 'nothing'), []).tooBig, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
