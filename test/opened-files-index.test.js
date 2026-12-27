// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opened-files-index.ts: the text of the opened files read off the main thread into the search index,
// always of the last list given.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createOpenedIndex, READ_TIMEOUT_MS } = require(srcPaths.file('src/main/opened-files-index'));
const { createFileLookup } = require(srcPaths.file('src/main/file-lookup'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opened-index-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function write(name, text) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
}

const stateOf = (...files) => ({ opened: files.map((filePath) => ({ filePath, openedAt: '2026-01-01T00:00:00.000Z' })), pinned: [], pinnedProjects: [] });

/** An index over a fake database that records what is written to it. */
function setup(deps = {}) {
  const written = [];
  const index = createOpenedIndex({
    deleteSearchType: (type) => written.push({ deleted: type }),
    upsertSearchEntries: (entries) => written.push({ entries }),
    ...deps,
  });
  return { index, written };
}

test('text and HTML files go in the index; images, binaries, folders and missing ones do not', async () => {
  const note = write('note.md', 'search me');
  const page = write('page.html', '<p>html</p>');
  const binary = write('data.unknown', Buffer.from([1, 0, 2]));
  const { index, written } = setup();
  await index(stateOf(note, write('pic.png', 'png'), binary, dir, path.join(dir, 'gone.md'), page));
  assert.deepEqual(written, [
    { deleted: 'opened' },
    {
      entries: [
        { id: note, type: 'opened', folder: '', title: `note.md ${dir}`, body: 'search me' },
        { id: page, type: 'opened', folder: '', title: `page.html ${dir}`, body: '<p>html</p>' },
      ],
    },
  ]);
});

test('a list given while one is being read is the one written', async () => {
  const first = write('first.md', 'one');
  const second = write('second.md', 'two');
  const real = createFileLookup();
  const reading = Promise.withResolvers();
  const given = Promise.withResolvers();
  const lookup = {
    ...real,
    stat: async (filePath) => {
      reading.resolve();
      await given.promise;
      return real.stat(filePath);
    },
  };
  const { index, written } = setup({ lookup });
  const running = index(stateOf(first));
  await reading.promise;
  const again = index(stateOf(second));
  assert.equal(again, running);
  given.resolve();
  await running;
  assert.deepEqual(
    written.filter((w) => w.entries).map((w) => w.entries.map((e) => e.id)),
    [[second]],
    'the first is not written',
  );
  // Done: the next list starts a run of its own.
  await index(stateOf(first));
  assert.deepEqual(
    written.at(-1).entries.map((e) => e.id),
    [first],
  );
});

test('an empty list, which has nothing to wait for, does not keep the next one out', async () => {
  const note = write('later.md', 'opened later');
  const { index, written } = setup();
  await index(stateOf());
  await index(stateOf(note));
  assert.deepEqual(
    written.filter((w) => w.entries).map((w) => w.entries.map((e) => e.id)),
    [[], [note]],
  );
});

test('an index that cannot be written is left as it is, with no error', async () => {
  const { index } = setup({
    deleteSearchType: () => {
      throw new Error('index closed');
    },
  });
  await assert.doesNotReject(index(stateOf(write('any.md', 'x'))));
});

test('a file has longer to be read than to be looked up', async () => {
  const times = [];
  const real = createFileLookup();
  const lookup = {
    ...real,
    run: (filePath, work, options) => {
      times.push(options.timeoutMs);
      return real.run(filePath, work, options);
    },
  };
  const { index, written } = setup({ lookup });
  await index(stateOf(write('slow.md', 'x')));
  assert.deepEqual(times, [READ_TIMEOUT_MS]);
  assert.equal(written.at(-1).entries.length, 1);
});
