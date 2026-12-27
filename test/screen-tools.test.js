// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two tools of the screen (src/main/screen/screen-tools.ts) beside those a
// session has: who is told of them, what they take, and who may call them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeEyes } = require('../testing/screen-fakes');

const { ScreenTools, withScreenTools } = require(srcPaths.file('src/main/screen/screen-tools'));
const { Looks } = require(srcPaths.file('src/main/screen/looks'));
const { ImageAnswer } = require(srcPaths.file('tool-image'));
const { Refusal } = require(srcPaths.file('session-control-messages'));
const { ExternalControl } = require(srcPaths.file('external/external-control'));

const NAMES = ['look_at_screen', 'annotate_screen'];

/** A core with one tool of its own, and the screen's beside it. */
function world({ on = true, sees = 'windows', mayLook = true } = {}) {
  const calls = [];
  const logged = [];
  const drawn = [];
  const { eyes } = fakeEyes({ sees });
  const looks = new Looks({
    eyes,
    isOn: () => on,
    isLocked: () => Promise.resolve(false),
    isAsking: () => false,
    isActing: () => false,
    inFront: () => null,
    drawings: {
      show: (drawing) => {
        drawn.push(drawing);
      },
      clear: () => {},
      extentsOf: () => [{ x: 0, y: 0, width: 9, height: 9 }],
      owns: () => false,
    },
  });
  const allowed = [];
  const lookers = {
    mayLook: () => mayLook,
    during: (id, todo) =>
      mayLook
        ? todo({
            id,
            name: id,
            allow: (wanted) => {
              allowed.push(wanted);
              return Promise.resolve();
            },
            mayStill: () => true,
            takeBack: () => {},
          })
        : Promise.reject(new Refusal('Not theirs.')),
  };
  const core = {
    givesImages: true,
    tools: () => [{ name: 'core' }],
    toolsFor: () => Promise.resolve([{ name: 'core' }, { name: 'land' }]),
    checkCaller: (id) => (id === 'gone' ? { ok: false, error: 'Not open.' } : { ok: true, callerId: `${id}-now` }),
    call: (...args) => {
      calls.push(args);
      return Promise.resolve({ ok: true, value: 'of the core' });
    },
  };
  const screen = new ScreenTools({
    looks,
    lookers,
    isOn: () => on,
    sees: eyes.sees,
    log: {
      error: (...args) => {
        logged.push(args);
      },
    },
  });
  const control = withScreenTools(core, () => screen);
  return { control, core, calls, logged, drawn, allowed, looks, screen };
}
const namesFor = async (control, callerId = 's1') => (await control.toolsFor({ callerId })).map(({ name }) => name);

test('a session that may look is told of the two tools, after those it has', async () => {
  assert.deepEqual(await namesFor(world().control), ['core', 'land', ...NAMES]);
  // OpenCode has one connection for a folder: who calls is known only at the call.
  assert.deepEqual(await namesFor(world().control, null), ['core', 'land', ...NAMES]);
});

test('nobody is told of them when they are off, cannot work here, or are not for that session', async () => {
  for (const options of [{ on: false }, { sees: 'nothing' }, { mayLook: false }]) assert.deepEqual(await namesFor(world(options).control), ['core', 'land']);
  const { core } = world();
  assert.deepEqual(await namesFor(withScreenTools(core, () => null)), ['core', 'land']);
});

test('a session that is not open any more is told so, and sees nothing', async () => {
  const { control, allowed } = world();
  assert.deepEqual(await control.call('gone', 'look_at_screen', {}), { ok: false, error: 'Not open.' });
  assert.deepEqual(allowed, []);
});

test('a call the session took back looks at nothing', async () => {
  const { control, allowed } = world();
  const { ok } = await control.call('s1', 'look_at_screen', {}, { signal: AbortSignal.abort() });
  assert.deepEqual([ok, allowed], [false, []]);
});

test('a look answers with an image, in the name of the session as it is called now', async () => {
  const { control, calls, allowed } = world();
  const { ok, value } = await control.call('s1', 'look_at_screen', { app: 'firefox' });
  assert.equal(ok, true);
  assert.ok(value instanceof ImageAnswer);
  assert.deepEqual([calls, allowed], [[], [{ kind: 'app', app: 'Firefox' }]]);
  assert.equal(control.givesImages, true);
});

test('what was seen can be drawn on', async () => {
  const { control, drawn } = world();
  const { value } = await control.call('s1', 'look_at_screen', {});
  const { shot } = JSON.parse(value.text);
  assert.deepEqual(await control.call('s1', 'annotate_screen', { shot, marks: [{ kind: 'step', x: 3, y: 4, number: 1, text: 'Here' }] }), { ok: true, value: { drawn: 1, seconds: 30 } });
  assert.equal(drawn[0].by, 's1-now');
});

test("any other tool is the core's", async () => {
  const { control, calls } = world();
  const context = { signal: new AbortController().signal };
  assert.deepEqual(await control.call('s1', 'core', { a: 1 }, context), { ok: true, value: 'of the core' });
  assert.deepEqual(calls, [['s1', 'core', { a: 1 }, context]]);
  // Before the app has its screen, the core says that it knows no such tool.
  await withScreenTools(world().core, () => null).call('s1', 'look_at_screen', {});
});

test('a session that may not, or is closed, gets a sentence', async () => {
  assert.deepEqual(await world({ mayLook: false }).control.call('s1', 'look_at_screen', {}), { ok: false, error: 'Not theirs.' });
  assert.deepEqual(await world().control.call('gone', 'look_at_screen', {}), { ok: false, error: 'Not open.' });
});

test('what the tools take is checked before anything is looked at', async () => {
  const { control, allowed } = world();
  for (const [name, args, reason] of [
    ['look_at_screen', { x: -1 }, /"x" must be a whole number from 0/],
    ['look_at_screen', { wholeScreen: 'yes' }, /"wholeScreen" must be true or false/],
    ['annotate_screen', { marks: [] }, /"shot" must be/],
    ['annotate_screen', { shot: 's', marks: [{ kind: 'window', x: 1, y: 1 }] }, /"marks" must be a list of 0 to 8 marks, each an object with "kind" \(circle, arrow, box, label, pointer, step\)/],
    ['annotate_screen', { shot: 's', marks: Array.from({ length: 9 }, () => ({ kind: 'pointer', x: 1, y: 1 })) }, /0 to 8 marks/],
    ['annotate_screen', { shot: 's', marks: [{ kind: 'label', x: 1, y: 1, text: 'a'.repeat(61) }] }, /"text" \(up to 60 characters\)/],
    ['annotate_screen', { shot: 's', marks: [{ kind: 'label', x: 1, y: 1, color: 'red' }] }, /0 to 8 marks/],
  ]) {
    const { ok, error } = await control.call('s1', name, args);
    assert.equal(ok, false);
    assert.match(error, reason);
  }
  assert.deepEqual(allowed, []);
});

test('an error that is a bug is logged, with nothing of the screen in it, and the agent hears a sentence', async () => {
  const { control, looks, logged } = world();
  looks.look = () => Promise.reject(new TypeError('broken'));
  assert.deepEqual(await control.call('s1', 'look_at_screen', { app: 'Secret plans' }), { ok: false, error: 'Axiboard could not complete this call.' });
  assert.equal(logged.length, 1);
  assert.doesNotMatch(JSON.stringify(logged), /Secret plans/);
});

test('no app outside Axiboard has them, however much the user lets it do', async () => {
  const external = new ExternalControl({ clients: { get: (id) => ({ id, name: 'App', level: 'start' }) }, host: { app: {} }, log: { info: () => {}, error: () => {} } });
  const names = (await external.toolsFor({ callerId: 'c1' })).map(({ name }) => name);
  assert.ok(names.includes('start_session'));
  assert.deepEqual(
    NAMES.filter((name) => names.includes(name)),
    [],
  );
});
