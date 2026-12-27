// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Downloading a speech model: resumed, cancelled, checked, and what is left on the disk when it goes wrong.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { sampleBytes, serveFile, sha256 } = require('../testing/model-server');
const { download, partOf } = require(srcPaths.file('src/main/speech/download'));

const FILE = sampleBytes(300_000);
const LOTS = 10 ** 12;

async function setUp(t, { bytes = FILE, free = LOTS, stallMs = 2000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-download-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const server = await serveFile(t, bytes);
  const target = path.join(dir, 'models', 'model.gguf');
  const seen = [];
  const controller = new AbortController();
  const start = (over = {}) =>
    download(
      {
        address: server.address,
        target,
        bytes: bytes.length,
        sha256: sha256(bytes),
        signal: controller.signal,
        onProgress: (step) => {
          seen.push(step);
        },
        ...over,
      },
      { fetchImpl: fetch, freeBytes: () => free, stallMs },
    );
  const leave = (part) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(partOf(target), part);
  };
  return { server, target, seen, controller, start, leave, files: () => fs.readdirSync(path.dirname(target)).sort() };
}

test('a model is downloaded, checked, and takes its name only then', async (t) => {
  const { start, target, seen, files, server } = await setUp(t);
  await start();
  assert.ok(fs.readFileSync(target).equals(FILE));
  assert.deepEqual(files(), ['model.gguf']);
  assert.deepEqual(server.asked, [null]);
  assert.equal(seen.at(-1).phase, 'checking');
  const received = seen.filter((step) => step.phase === 'downloading').map((step) => step.bytes);
  assert.equal(received.at(-1), FILE.length);
  assert.deepEqual(
    received,
    received.toSorted((a, b) => a - b),
  );
});

test('when the network drops, what came is kept, and the next download goes on from there', async (t) => {
  const { start, target, server, files, seen } = await setUp(t);
  server.behave.cutAfter = 100_000;
  await assert.rejects(start(), { code: 'offline' });
  assert.deepEqual(files(), ['model.gguf.part']);
  const kept = fs.statSync(partOf(target)).size;
  assert.ok(kept > 0 && kept <= 100_000, String(kept));
  delete server.behave.cutAfter;
  seen.length = 0;
  await start();
  assert.deepEqual(server.asked, [null, `bytes=${kept}-`]);
  assert.ok(seen[0].bytes >= kept);
  assert.ok(fs.readFileSync(target).equals(FILE));
});

test('an answer that ends early without an error is a dropped network too', async (t) => {
  const { start, server, files } = await setUp(t);
  server.behave.send = FILE.subarray(0, 50_000);
  await assert.rejects(start(), { code: 'offline' });
  assert.deepEqual(files(), ['model.gguf.part']);
});

test('a server that does not resume sends the whole file, which starts again from nothing', async (t) => {
  const { start, target, server, leave } = await setUp(t);
  leave(Buffer.alloc(120_000, 7));
  server.behave.noResume = true;
  await start();
  assert.deepEqual(server.asked, ['bytes=120000-']);
  assert.ok(fs.readFileSync(target).equals(FILE));
});

test('a server that resumes from another point is asked again for the whole file', async (t) => {
  const { start, target, server, leave } = await setUp(t);
  leave(FILE.subarray(0, 120_000));
  server.behave.wrongRange = true;
  await start();
  assert.deepEqual(server.asked, ['bytes=120000-', null]);
  assert.ok(fs.readFileSync(target).equals(FILE));
});

test('a server that says the rest is not there is asked again for the whole file, once', async (t) => {
  const { start, server, leave, files } = await setUp(t);
  leave(FILE.subarray(0, 120_000));
  server.behave.send = FILE.subarray(0, 60_000);
  await assert.rejects(start(), { code: 'offline' });
  assert.deepEqual(server.asked, ['bytes=120000-', null]);
  assert.deepEqual(files(), ['model.gguf.part']);
});

test('a refusal says its status and keeps what came before', async (t) => {
  const { start, server, leave, files } = await setUp(t);
  leave(FILE.subarray(0, 120_000));
  server.behave.status = 503;
  await assert.rejects(start(), (err) => err.code === 'refused' && /503/.test(err.message));
  assert.deepEqual(files(), ['model.gguf.part']);
});

test('a file that is not the one of the catalog is thrown away', async (t) => {
  const { start, server, files } = await setUp(t);
  server.behave.send = Buffer.alloc(FILE.length, 1);
  await assert.rejects(start(), { code: 'damaged' });
  assert.deepEqual(files(), []);
});

test('a file longer than the one of the catalog is stopped and thrown away', async (t) => {
  const { start, server, files } = await setUp(t);
  server.behave.send = Buffer.concat([FILE, FILE]);
  await assert.rejects(start(), { code: 'damaged' });
  assert.deepEqual(files(), []);
});

test('a part longer than the file is of no use: the download starts again', async (t) => {
  const { start, target, server, leave } = await setUp(t);
  leave(Buffer.alloc(FILE.length + 1));
  await start();
  assert.deepEqual(server.asked, [null]);
  assert.ok(fs.readFileSync(target).equals(FILE));
});

test('a part that was already whole when the app closed is only checked', async (t) => {
  const { start, target, server, leave } = await setUp(t);
  leave(FILE);
  await start();
  assert.deepEqual(server.asked, []);
  assert.ok(fs.readFileSync(target).equals(FILE));
});

test('without room for the file nothing is asked of the network, and the answer has the two numbers, and says them in words', async (t) => {
  const { start, server } = await setUp(t, { free: 1_240_000 });
  await assert.rejects(start(), (err) => err.code === 'disk-full' && err.needed > FILE.length && err.free === 1_240_000 && /the download needs \d+ MB, and 1 MB are free$/.test(err.message));
  assert.deepEqual(server.asked, []);
});

test('what has already come counts as room', async (t) => {
  const { start, target, leave } = await setUp(t, { free: 500_000_000 + 100_000 });
  leave(FILE.subarray(0, 200_000));
  await start();
  assert.ok(fs.readFileSync(target).equals(FILE));
});

test('a disk that fills up on the way gets its room back', async (t) => {
  const { start, files } = await setUp(t);
  const open = fs.promises.open.bind(fs.promises);
  t.mock.method(fs.promises, 'open', async (file, flags) => {
    const handle = await open(file, flags);
    if (flags !== 'r')
      t.mock.method(handle, 'appendFile', async () => {
        throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
      });
    return handle;
  });
  await assert.rejects(start(), { code: 'disk-full' });
  assert.deepEqual(files(), []);
});

test('another error of the disk is told as it is, and keeps the part', async (t) => {
  const { start, leave, files } = await setUp(t);
  leave(FILE.subarray(0, 10));
  t.mock.method(fs.promises, 'open', async () => {
    throw Object.assign(new Error('permission denied'), { code: 'EACCES', syscall: 'open' });
  });
  await assert.rejects(start(), /permission denied/);
  assert.deepEqual(files(), ['model.gguf.part']);
});

test('cancelled while it comes, it stops and says so', async (t) => {
  const { start, server, controller, files } = await setUp(t);
  server.behave.stallAfter = 100_000;
  await assert.rejects(
    start({
      onProgress: () => {
        controller.abort();
      },
    }),
    { code: 'cancelled' },
  );
  assert.deepEqual(files(), ['model.gguf.part']);
});

test('cancelled before it starts, or while the file is checked, it does not take its name', async (t) => {
  const { start, controller, leave, files } = await setUp(t);
  leave(FILE);
  await assert.rejects(
    start({
      onProgress: (step) => {
        if (step.phase === 'checking') controller.abort();
      },
    }),
    { code: 'cancelled' },
  );
  assert.deepEqual(files(), ['model.gguf.part']);
  await assert.rejects(start(), { code: 'cancelled' });
});

test('a connection that says nothing for too long counts as dropped', async (t) => {
  const { start, server, files } = await setUp(t, { stallMs: 100 });
  server.behave.stallAfter = 100_000;
  await assert.rejects(start(), { code: 'offline' });
  assert.deepEqual(files(), ['model.gguf.part']);
});

test('without a network at all the answer is the same', async (t) => {
  const { start } = await setUp(t);
  await assert.rejects(start({ address: 'http://127.0.0.1:1/model.gguf' }), { code: 'offline' });
});

test('an answer without a body is a dropped network', async (t) => {
  const { target } = await setUp(t);
  const bodiless = { fetchImpl: async () => new Response(null, { status: 200 }), freeBytes: () => LOTS, stallMs: 1000 };
  await assert.rejects(download({ address: 'http://127.0.0.1:1/', target, bytes: 5, sha256: '', signal: new AbortController().signal, onProgress: () => {} }, bodiless), { code: 'offline' });
});
