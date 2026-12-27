// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copying a folder out of app.asar (src/main/archive-copy.ts), under the Electron the app ships: plain Node reads no archive.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FILES = { 'brief.md': '# {{name}}\n', 'notes/README.md': 'Notes, è così.\n' };

/** @param {import('node:test').TestContext} t */
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-archive-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/**
 * An archive with `templates/brief.md` and `templates/notes/README.md`: the sizes, the list of the files, then their bytes.
 * @param {string} at
 */
function writeArchive(at) {
  const [brief, notes] = Object.values(FILES).map((text) => Buffer.from(text));
  const list = Buffer.from(
    JSON.stringify({
      files: {
        templates: {
          files: {
            'brief.md': { size: brief.length, offset: '0' },
            notes: { files: { 'README.md': { size: notes.length, offset: String(brief.length) } } },
          },
        },
      },
    }),
  );
  const padded = Math.ceil(list.length / 4) * 4;
  const sizes = Buffer.alloc(16);
  [4, padded + 8, padded + 4, list.length].forEach((size, i) => {
    sizes.writeUInt32LE(size, i * 4);
  });
  fs.writeFileSync(at, Buffer.concat([sizes, list, Buffer.alloc(padded - list.length), brief, notes]));
}

/** @param {string} dir */
const filesIn = (dir) => Object.fromEntries(Object.keys(FILES).map((name) => [name, fs.readFileSync(path.join(dir, name), 'utf8')]));

test('a folder comes out of the archive of the app whole', (t) => {
  const dir = tempDir(t);
  writeArchive(path.join(dir, 'app.asar'));
  const ran = spawnSync(
    String(require('electron')),
    [
      '-e',
      `
    const { copyFromArchive } = require(${JSON.stringify(srcPaths.file('archive-copy.js'))});
    copyFromArchive(${JSON.stringify(path.join(dir, 'app.asar', 'templates'))}, ${JSON.stringify(path.join(dir, 'out'))});
  `,
    ],
    { cwd: path.join(__dirname, '..'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' },
  );
  assert.equal(ran.status, 0, ran.stderr);
  assert.deepEqual(filesIn(path.join(dir, 'out')), FILES);
});

test('so does a folder on the disk, as when the app runs from its sources', (t) => {
  const dir = tempDir(t);
  for (const [name, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(dir, 'in', name)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'in', name), text);
  }
  require(srcPaths.file('archive-copy.js')).copyFromArchive(path.join(dir, 'in'), path.join(dir, 'out'));
  assert.deepEqual(filesIn(path.join(dir, 'out')), FILES);
});
