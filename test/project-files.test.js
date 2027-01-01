// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { MAX_PREVIEW_BYTES, MAX_MEDIA_PREVIEW_BYTES, listProjectDirectory, readProjectFile, resolveProjectEntry } = require(srcPaths.file('project-files'));

test('project directory listing sorts folders first and marks previewable files', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-files-'));
  try {
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'notes.md'), '# Notes\n');
    fs.writeFileSync(path.join(root, 'image.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const entries = await listProjectDirectory(root);
    assert.deepEqual(
      entries.map((entry) => entry.name),
      ['src', 'image.png', 'notes.md'],
    );
    assert.equal(entries.find((entry) => entry.name === 'notes.md').viewable, true);
    assert.equal(entries.find((entry) => entry.name === 'image.png').viewable, true);
    assert.equal(entries.find((entry) => entry.name === 'image.png').previewType, 'image');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('image, PDF and PowerPoint previews preserve bytes and HTML preserves editable source and encoded URLs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-files-'));
  try {
    const media = [
      ['photo.PNG', 'image/png', 'image'],
      ['photo.jpeg', 'image/jpeg', 'image'],
      ['animated.gif', 'image/gif', 'image'],
      ['icon.svg', 'image/svg+xml', 'image'],
      ['photo.webp', 'image/webp', 'image'],
      ['photo.avif', 'image/avif', 'image'],
      ['report.PDF', 'application/pdf', 'pdf'],
      ['deck.PPTX', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
    ];
    const bytes = Buffer.from([0, 1, 127, 128, 254, 255]);
    for (const [name, mimeType, type] of media) {
      fs.writeFileSync(path.join(root, name), bytes);
      const result = readProjectFile(root, name);
      assert.equal(result.previewType, type);
      assert.equal(result.mimeType, mimeType);
      assert.deepEqual(Buffer.from(result.base64, 'base64'), bytes);
      assert.equal(result.content, undefined, 'binary files must never enter the text editor');
    }
    const html = '<!doctype html><h1>Hello</h1><img src="photo.PNG">';
    fs.writeFileSync(path.join(root, 'page #1.htm'), html);
    const result = readProjectFile(root, 'page #1.htm');
    assert.equal(result.previewType, 'html');
    assert.equal(result.content, html);
    assert.ok(result.fileUrl.endsWith('/page%20%231.htm'));
    assert.equal(result.base64, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('media previews have a separate size limit and stay confined to the project', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-files-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-outside-files-'));
  try {
    fs.writeFileSync(path.join(root, 'large.pdf'), Buffer.alloc(MAX_PREVIEW_BYTES + 1));
    assert.equal(readProjectFile(root, 'large.pdf').previewType, 'pdf');
    fs.writeFileSync(path.join(root, 'oversized.png'), '');
    fs.truncateSync(path.join(root, 'oversized.png'), MAX_MEDIA_PREVIEW_BYTES + 1);
    assert.throws(() => readProjectFile(root, 'oversized.png'), /too large/);
    assert.equal((await listProjectDirectory(root)).find((entry) => entry.name === 'oversized.png').viewable, false);
    fs.writeFileSync(path.join(outside, 'private.pdf'), '%PDF');
    fs.symlinkSync(path.join(outside, 'private.pdf'), path.join(root, 'escape.pdf'));
    assert.throws(() => readProjectFile(root, 'escape.pdf'), /outside/);
    assert.throws(() => readProjectFile(root, '../private.pdf'), /outside/);
    assert.throws(() => readProjectFile(root, '.'), /cannot be previewed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('project file reads are confined to the project and reject binary or oversized files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-files-'));
  try {
    fs.writeFileSync(path.join(root, 'app.js'), 'console.log("ok");\n');
    fs.writeFileSync(path.join(root, 'archive.zip'), 'not really a zip');
    fs.writeFileSync(path.join(root, 'binary-data'), Buffer.from([1, 0, 2, 0]));
    fs.writeFileSync(path.join(root, 'large.txt'), Buffer.alloc(MAX_PREVIEW_BYTES + 1));

    assert.equal(readProjectFile(root, 'app.js').content, 'console.log("ok");\n');
    assert.throws(() => readProjectFile(root, 'archive.zip'), /cannot be previewed/);
    assert.throws(() => readProjectFile(root, 'binary-data'), /cannot be previewed/);
    assert.throws(() => readProjectFile(root, 'large.txt'), /too large/);
    assert.throws(() => resolveProjectEntry(root, '../outside.txt'), /outside/);
    assert.throws(() => resolveProjectEntry(root, path.join(root, 'app.js')), /Invalid/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('PPTX files are selectable in the file browser with bounded binary reads', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-pptx-files-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'slides.PPTX');
  fs.writeFileSync(file, Buffer.alloc(MAX_PREVIEW_BYTES + 1));
  assert.equal(readProjectFile(root, 'slides.PPTX').previewType, 'pptx');
  assert.match(readProjectFile(root, 'slides.PPTX').previewUrl, /^axiboard-preview:\/\/[a-f0-9]{48}\/pptx-preview\.html$/);
  assert.equal((await listProjectDirectory(root))[0].viewable, true);
  assert.equal((await listProjectDirectory(root))[0].previewType, 'pptx');
  fs.truncateSync(file, MAX_MEDIA_PREVIEW_BYTES + 1);
  assert.equal((await listProjectDirectory(root))[0].viewable, false);
  assert.throws(() => readProjectFile(root, 'slides.PPTX'), /too large/);
});

test('a presentation is read where the app has no page to draw it, as in Axiboard Server', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-pptx-nopage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'slides.pptx'), 'deck');
  const exists = fs.existsSync;
  t.mock.method(fs, 'existsSync', (file) => (String(file).endsWith('pptx-preview.html') ? false : exists(file)));
  const read = readProjectFile(root, 'slides.pptx');
  assert.equal(read.previewType, 'pptx');
  assert.equal(read.previewUrl, undefined);
  assert.equal(Buffer.from(read.base64, 'base64').toString(), 'deck');
});

test('unavailable preview errors are distinct from missing files and directories', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-external-file-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'report.docx'), 'document');
  fs.writeFileSync(path.join(root, 'large.txt'), '');
  fs.truncateSync(path.join(root, 'large.txt'), MAX_PREVIEW_BYTES + 1);
  for (const name of ['report.docx', 'large.txt']) {
    assert.throws(() => readProjectFile(root, name), { code: 'PREVIEW_UNAVAILABLE' });
  }
  assert.throws(() => readProjectFile(root, 'missing.docx'), { code: 'ENOENT' });
  assert.throws(
    () => readProjectFile(root, '.'),
    (error) => error.code !== 'PREVIEW_UNAVAILABLE',
  );
});

test('OS file opening passes the exact local path and reports launch failures', async (t) => {
  const { openFileExternally } = require(srcPaths.file('project-files'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-external-file-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'My report & notes.docx');
  fs.writeFileSync(file, 'document');
  const calls = [];
  const shell = {
    openPath: async (value) => {
      calls.push(value);
      return '';
    },
  };
  assert.equal((await openFileExternally(file, root, shell)).filePath, fs.realpathSync(file));
  assert.deepEqual(calls, [fs.realpathSync(file)]);
  await assert.rejects(openFileExternally('report.docx', null, shell), /absolute/);
  await assert.rejects(openFileExternally('https://example.com/file.docx', null, shell), /absolute/);
  await assert.rejects(openFileExternally(root, null, shell), /Not a file/);
  await assert.rejects(openFileExternally(path.join(root, 'missing.docx'), null, shell), { code: 'ENOENT' });
  assert.equal(calls.length, 1);
  await assert.rejects(openFileExternally(file, null, { openPath: async () => 'No default application' }), /No default application/);
});

test('project-scoped OS opening rechecks containment including symlink targets', async (t) => {
  const { openFileExternally } = require(srcPaths.file('project-files'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-external-file-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'project');
  fs.mkdirSync(project);
  const outside = path.join(root, 'outside.docx');
  fs.writeFileSync(outside, 'document');
  fs.symlinkSync(outside, path.join(project, 'escape.docx'));
  const calls = [];
  const shell = {
    openPath: async (file) => {
      calls.push(file);
      return '';
    },
  };
  await assert.rejects(openFileExternally(outside, project, shell), /outside/);
  await assert.rejects(openFileExternally(path.join(project, 'escape.docx'), project, shell), /outside/);
  assert.deepEqual(calls, []);
});

test('a big folder is listed without stopping the app, a few entries at a time, and the answer is the same in the same order', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-list-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (let n = 0; n < 300; n += 1) fs.writeFileSync(path.join(root, `file ${n}.txt`), `text ${n}`);
  fs.mkdirSync(path.join(root, 'folder'));
  let busy = 0;
  let most = 0;
  for (const name of ['lstat', 'open']) {
    const real = fs.promises[name];
    t.mock.method(fs.promises, name, async (...args) => {
      busy += 1;
      most = Math.max(most, busy);
      try {
        return await real.apply(fs.promises, args);
      } finally {
        busy -= 1;
      }
    });
  }
  let ticks = 0;
  const timer = setInterval(() => {
    ticks += 1;
  }, 0);
  let entries;
  try {
    entries = await listProjectDirectory(root);
  } finally {
    clearInterval(timer);
  }
  assert.equal(entries.length, 301);
  assert.deepEqual(
    entries.slice(0, 4).map((entry) => entry.name),
    ['folder', 'file 0.txt', 'file 1.txt', 'file 2.txt'],
  );
  assert.equal(
    entries.every((entry) => entry.type === 'directory' || entry.viewable),
    true,
  );
  assert.ok(ticks > 2, `the loop of the thread ran ${ticks} times while the folder was listed`);
  assert.ok(most > 1 && most <= 8, `${most} entries were looked at at once`);
});

test('an entry that cannot be looked at stops the listing with its error, and a text that cannot be read is only not viewable', { skip: process.platform === 'win32' }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-list-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'a.txt'), 'text');
  fs.writeFileSync(path.join(root, 'b.txt'), 'text');
  const open = fs.promises.open;
  t.mock.method(fs.promises, 'open', async (file, ...rest) => {
    if (String(file).endsWith('b.txt')) throw new Error('EIO');
    return open.call(fs.promises, file, ...rest);
  });
  assert.deepEqual(
    (await listProjectDirectory(root)).map((entry) => [entry.name, entry.viewable]),
    [
      ['a.txt', true],
      ['b.txt', false],
    ],
  );
  t.mock.restoreAll();
  const lstat = fs.promises.lstat;
  t.mock.method(fs.promises, 'lstat', async (file, ...rest) => {
    if (String(file).endsWith('b.txt')) throw Object.assign(new Error(code), { code });
    return lstat.call(fs.promises, file, ...rest);
  });
  let code = 'EACCES';
  await assert.rejects(listProjectDirectory(root), { code: 'EACCES' });
  code = 'ENOENT';
  assert.deepEqual(
    (await listProjectDirectory(root)).map((entry) => entry.name),
    ['a.txt'],
    'one that went away since the folder was read is left out',
  );
});
