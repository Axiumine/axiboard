// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a phone may read and save from the sidebar's Files tab: only the files
// its lists hold (opened, pinned, agent files), whatever folder they are in.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createListedFiles } = require(srcPaths.file('src/main/remote-listed-files'));

// nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- SHA-1 only names a file's content, as the app's file version does, and secures nothing
const sha1 = (data) => crypto.createHash('sha1').update(data).digest('hex');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'listed-files-')));
fs.mkdirSync(path.join(dir, 'sub'));
const listedPath = path.join(dir, 'a.md');
const notListed = path.join(dir, 'settings.json');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function reset() {
  fs.writeFileSync(listedPath, '# A\n');
  fs.writeFileSync(notListed, '{"token":"secret"}\n');
}

const listedFiles = () => createListedFiles({ listed: () => [listedPath] });

test('a listed file is read with its version', async () => {
  reset();
  const file = await listedFiles().read(listedPath);
  assert.equal(file.ok, true);
  assert.equal(file.content, '# A\n');
  assert.match(file.version, /^[0-9a-f]{40}$/);
});

test('a file that is not listed is refused', async () => {
  reset();
  assert.deepEqual(await listedFiles().read(notListed), { ok: false, error: 'Not a file of the Files tab' });
  assert.deepEqual(await listedFiles().save(notListed, 'x'), { ok: false, error: 'Not a file of the Files tab' });
  assert.equal(fs.readFileSync(notListed, 'utf8'), '{"token":"secret"}\n');
});

test('a path that resolves to a listed file is read', async () => {
  reset();
  const file = await listedFiles().read(`${dir}/sub/../a.md`);
  assert.equal(file.ok, true);
  assert.equal(file.content, '# A\n');
});

test('a save of a listed file writes it and returns the new version', async () => {
  reset();
  const saved = await listedFiles().save(listedPath, '# B\n');
  assert.deepEqual(saved, { ok: true, version: sha1('# B\n') });
  assert.equal(fs.readFileSync(listedPath, 'utf8'), '# B\n');
});

test('a save with an old version is refused with CHANGED', async () => {
  reset();
  const saved = await listedFiles().save(listedPath, '# B\n', sha1('something else'));
  assert.equal(saved.ok, false);
  assert.equal(saved.code, 'CHANGED');
  assert.equal(fs.readFileSync(listedPath, 'utf8'), '# A\n');
});

test('a path that is not a string or not there is refused', async () => {
  reset();
  assert.deepEqual(await listedFiles().read(42), { ok: false, error: 'Not a file of the Files tab' });
  assert.deepEqual(await listedFiles().read(path.join(dir, 'missing.md')), { ok: false, error: 'Not a file of the Files tab' });
});

test('a phone may pin only a file the lists already hold', async () => {
  reset();
  const files = createListedFiles({ listed: () => [listedPath], pinnable: () => [listedPath] });
  assert.equal(await files.canPin(listedPath), true);
  assert.equal(await files.canPin(notListed), false);
  assert.equal(await files.canPin(`${dir}/sub/../a.md`), true);
  assert.equal(await files.canPin('relative.md'), false);
});

test('a read waits for the file to be reachable before touching it on the main thread', async () => {
  reset();
  // A macOS prompt for the folder (Downloads, Documents…) makes the open wait: it must wait on libuv's threads.
  let reachable;
  let asked;
  const probing = new Promise((resolve) => {
    asked = resolve;
  });
  const probed = [];
  const files = createListedFiles({
    listed: () => [listedPath],
    probe: (filePath) => {
      probed.push(filePath);
      asked();
      return new Promise((resolve) => {
        reachable = resolve;
      });
    },
  });
  const reading = files.read(listedPath);
  assert.ok(reading instanceof Promise);
  await probing;
  assert.deepEqual(probed, [listedPath]);
  let done = false;
  reading.then(() => {
    done = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(done, false);
  reachable();
  const file = await reading;
  assert.equal(file.content, '# A\n');
});

test('a file macOS keeps Axiboard out of is refused with the reason', async () => {
  reset();
  const denied = Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
  const files = createListedFiles({
    listed: () => [listedPath],
    probe: async () => {
      throw denied;
    },
  });
  const file = await files.read(listedPath);
  assert.equal(file.ok, false);
  assert.match(file.error, /Privacy & Security/);
  assert.equal(fs.readFileSync(listedPath, 'utf8'), '# A\n');
  assert.equal((await files.save(listedPath, 'x')).ok, false);
  assert.equal(fs.readFileSync(listedPath, 'utf8'), '# A\n');
});

test("a phone's changes to the lists are made in the order asked, and a pin only of a listed file", async () => {
  reset();
  const files = createListedFiles({ listed: () => [listedPath], pinnable: () => [listedPath] });
  const made = [];
  const apply = (name) => () => {
    made.push(name);
    return Promise.resolve(`${name} described`);
  };
  // Listed under another spelling: the pin is checked on disk, and the change after it waits.
  const pin = files.change(`${dir}/sub/../a.md`, apply('pin'));
  const remove = files.change(null, apply('remove'));
  assert.deepEqual(made, []);
  assert.deepEqual(await Promise.all([pin, remove]), ['pin described', 'remove described']);
  assert.deepEqual(made, ['pin', 'remove']);
  assert.deepEqual(await files.change(notListed, apply('other')), { error: 'Only a file of the Files tab can be pinned' });
  assert.deepEqual(made, ['pin', 'remove']);
});
