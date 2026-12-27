// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-mcp-host.ts: the connection that is lost, closed or cannot serve, and the reconnections.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { APP, settle, fakeService, makeHost, request, connected } = require('./helpers/opencode-mcp-host-rig');

test('after a loss, every 100 ms for 30 s, then slower, up to every 5 s, reading the registration each time', async () => {
  const made = makeHost({ onCreate: (socket) => socket.drop(1006) });
  const socket = await connected(made);
  socket.drop(1006);
  await settle();
  const attemptsAt = [];
  const counted = made.service.discovers;
  for (let elapsed = 0; elapsed < 60_000; elapsed += 50) {
    const before = made.WebSocket.made.length;
    await made.timers.advance(50);
    if (made.WebSocket.made.length > before) attemptsAt.push(made.timers.now());
  }
  const gaps = attemptsAt.slice(1).map((at, i) => at - attemptsAt[i]);
  const fast = gaps.filter((gap) => gap === 100).length;
  assert.ok(fast >= 295 && fast <= 300, `${fast} tries 100 ms apart`);
  assert.deepEqual(gaps.slice(fast), [200, 400, 800, 1600, 3200, 5000, 5000, 5000, 5000, 5000].slice(0, gaps.length - fast));
  assert.ok(gaps.slice(fast).every((gap) => gap <= 5000));
  assert.equal(made.service.discovers - counted, attemptsAt.length, 'the registration is read again for each try');
});

test('1006 and 1012 try again at once; 1011 backs off and is logged without the secret', async () => {
  for (const [code, firstGap] of [
    [1006, 100],
    [1012, 100],
    [1011, 200],
  ]) {
    const made = makeHost();
    const socket = await connected(made);
    socket.drop(code);
    await settle();
    const before = made.WebSocket.made.length;
    await made.timers.advance(firstGap - 1);
    assert.equal(made.WebSocket.made.length, before, String(code));
    await made.timers.advance(1);
    assert.equal(made.WebSocket.made.length, before + 1, String(code));
    assert.equal(
      made.log.lines.some((line) => /attach/.test(line)),
      code === 1011,
      String(code),
    );
    assert.equal(
      made.log.lines.some((line) => line.includes('secret')),
      false,
    );
  }
});

/** The times of the connections made in the next `ms`. */
async function attemptsOver(made, ms) {
  const before = made.WebSocket.made.length;
  await made.timers.advance(ms);
  return made.WebSocket.made.slice(before).map((socket) => socket.at);
}
const gapsOf = (times) => times.slice(1).map((at, i) => at - times[i]);

test('1011 after the connection opened backs off over time, up to 5 s, and is logged once until it changes', async () => {
  let behaviour = 'attach fails';
  const made = makeHost({
    onCreate(socket) {
      socket.accept();
      if (behaviour === 'attach fails') socket.drop(1011);
      // Whether OpenCode lists the tools before it fails an attach is not known (the trial never saw a 1011).
      else if (behaviour === 'lists, then attach fails') {
        socket.receive(request(1, 'tools/list'));
        setImmediate(() => socket.drop(1011));
      } else socket.receive(request(1, 'tools/list'));
    },
  });
  made.host.retain(APP, 'a');
  const times = await attemptsOver(made, 60_000); // the first one included
  assert.deepEqual(gapsOf(times).slice(0, 8), [200, 400, 800, 1600, 3200, 5000, 5000, 5000]);
  assert.ok(times.length <= 20, `${times.length} connections in 60 s`);
  const said = () => made.log.lines.filter((line) => /could not attach/.test(line)).length;
  assert.equal(said(), 1);
  // A connection that listed the tools and then failed its attach is no recovery either.
  behaviour = 'lists, then attach fails';
  const listing = gapsOf(await attemptsOver(made, 30_000));
  assert.ok(listing.length >= 4 && listing.every((gap) => gap === 5000), `gaps ${listing}`);
  assert.equal(said(), 1);
  // One that served and then closed for another reason is: the count starts again, and a new 1011 is said again.
  behaviour = 'serves';
  await made.timers.advance(5000);
  const serving = made.WebSocket.made.at(-1);
  assert.equal(serving.sent[0]?.id, 1, 'it answered tools/list');
  behaviour = 'attach fails';
  serving.drop(1012);
  await settle();
  const droppedAt = made.timers.now();
  const again = await attemptsOver(made, 2000);
  assert.deepEqual([again[0] - droppedAt, ...gapsOf(again)], [100, 200, 400, 800]);
  assert.equal(said(), 2, 'said again: it had changed');
});

test('a 1011 that ends a connection that worked for a while is said again, even after an earlier 1011', async () => {
  let fails = true;
  const made = makeHost({
    onCreate(socket) {
      socket.accept();
      if (fails) socket.drop(1011);
      else socket.receive(request(1, 'tools/list'));
    },
  });
  const said = () => made.log.lines.filter((line) => /could not attach/.test(line)).length;
  made.host.retain(APP, 'a');
  await made.timers.advance(1000);
  assert.equal(said(), 1);
  fails = false;
  await made.timers.advance(5000);
  const working = made.WebSocket.made.at(-1);
  assert.equal(working.sent[0]?.id, 1, 'it served');
  await made.timers.advance(60 * 60_000); // an hour of work
  fails = true;
  working.drop(1011);
  await settle();
  assert.equal(said(), 2);
});

test('a connection that opens but never serves is not a recovery: 100 ms for 30 s, then slower', async () => {
  const made = makeHost({
    onCreate(socket) {
      socket.accept();
      socket.drop(1006);
    },
  });
  made.host.retain(APP, 'a');
  const gaps = gapsOf(await attemptsOver(made, 60_000));
  const fast = gaps.filter((gap) => gap === 100).length;
  assert.ok(fast >= 295 && fast <= 300, `${fast} tries 100 ms apart`);
  assert.deepEqual(gaps.slice(fast, fast + 6), [200, 400, 800, 1600, 3200, 5000]);
});

test('a service that is gone, or on a new port, is found again; a new session tries at once', async () => {
  const service = fakeService();
  const made = makeHost({ service });
  const socket = await connected(made, APP, 'a');
  service.up = false;
  socket.drop(1006);
  await made.timers.advance(40_000); // backing off by now
  const tries = service.discovers;
  service.up = true;
  made.host.retain(APP, 'b');
  await settle();
  assert.equal(service.discovers, tries + 1, 'at once, not after the backoff');
  assert.equal(made.WebSocket.made.length, 2);
});
