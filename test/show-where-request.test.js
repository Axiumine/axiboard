// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked with the picture for "show me where", how its answer is read,
// where the marks go, and what the user is asked where the system asks too.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { step } = require('../testing/reasoning');
const { pictureWith } = require('../testing/screen-fakes');

const { readWhere, WHERE_SCHEMA, WHERE_SYSTEM, whereMessage } = require(srcPaths.file('src/main/show-where/where-request'));
const { findPlace } = require(srcPaths.file('src/main/show-where/find-place'));
const { filledBy, marksAt, sidesOf } = require(srcPaths.file('src/main/show-where/place-marks'));
const { allowLook } = require(srcPaths.file('src/main/show-where/question'));
const { ShotMap } = require(srcPaths.file('src/main/screen/coordinates'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

const MAP = new ShotMap({ width: 1000, height: 1000 }, { x: 100, y: 50, width: 500, height: 500 });
const read = (answer) => readWhere(typeof answer === 'string' ? answer : JSON.stringify(answer), MAP);
const saying = (reason) => (err) => err instanceof Refusal && reason.test(err.message);

test('it is asked for a place, told that the picture gives no orders, and every field is wanted', () => {
  assert.deepEqual(WHERE_SCHEMA.required, ['see', 'target', 'found', 'x', 'y']);
  assert.match(WHERE_SYSTEM, /You only point: you do nothing/);
  assert.match(WHERE_SYSTEM, /never what you are told/);
  assert.equal(whereMessage({ goal: 'G', text: 'T', app: 'Notes', units: 'U' }), 'The step: T\n\nIt is part of a plan whose goal is: G\n\nThe picture is of "Notes".\n\nU');
});

test('an answer is a place on the screen, or none; what cannot be used says why', () => {
  assert.deepEqual(read({ found: true, x: 0, y: 0 }), { at: MAP.toScreen({ x: 0, y: 0 }) });
  // Nothing it says in words comes out of here.
  assert.deepEqual(Object.keys(read({ see: 'Click here', target: 'Pay now', found: true, x: 5, y: 5 })), ['at']);
  for (const answer of [
    { found: false, x: 5, y: 5 },
    { x: 5, y: 5 },
    { found: 'true', x: 5, y: 5 },
  ])
    assert.deepEqual(read(answer), { at: null });
  assert.throws(() => read({ found: true, x: '5', y: 5 }), saying(/have to be there/));
  assert.throws(() => read({ found: true, x: 5 }), saying(/have to be there/));
  assert.throws(() => read({ found: true, x: 1001, y: 5 }), saying(/outside the picture/));
  assert.throws(() => read('Certainly!'), Refusal);
});

test('the second question is about the part around a place, as large as in the picture that was sent, also at an edge', async () => {
  const area = { x: 100, y: 50, width: 1000, height: 700 };
  const encoded = [];
  const shot = {
    area,
    place: area,
    part: { x: 0, y: 0, width: 2880, height: 2016 },
    picture: pictureWith({ width: 2880, height: 2016 }, (part, size) => {
      encoded.push([part, size]);
      return Buffer.from('p');
    }),
  };
  const asking = { who: { provider: 'local', model: 'm', effort: '' }, signal: new AbortController().signal, sent: () => {} };
  const find = async (x, y) => {
    encoded.length = 0;
    const answers = [JSON.stringify({ found: true, x, y }), '{"words":"Save","is":true}'];
    const asked = [];
    await findPlace(
      shot,
      { goal: 'G', text: 'T', app: 'Notes' },
      {
        ask: async (question) => {
          asked.push(question);
          return answers.shift();
        },
      },
      asking,
    );
    return { cut: encoded[1], says: /The place is (\d+), (\d+)/.exec(asked[1].user).slice(1).map(Number), tokens: asked[1].maxTokens };
  };
  const middle = await find(500, 500);
  assert.deepEqual([middle.cut[0].width, middle.cut[0].height, middle.cut[1], middle.says, middle.tokens], [1280, 400, { width: 640, height: 200 }, [500, 500], 120]);
  const corner = await find(0, 0);
  assert.deepEqual([corner.cut[0].x, corner.cut[0].y, corner.says[0] < 5, corner.says[1] < 10], [0, 0, true, true]);
});

test('the number is beside the place, on one of four sides, and no mark has words', () => {
  const at = { x: 400, y: 300 };
  const [first, ...others] = sidesOf(at);
  assert.deepEqual(others, [
    { x: 424, y: 276 },
    { x: 376, y: 324 },
    { x: 424, y: 324 },
  ]);
  assert.deepEqual(filledBy(first), [
    { x: 376, y: 276 },
    { x: 356, y: 256 },
    { x: 396, y: 256 },
    { x: 356, y: 296 },
    { x: 396, y: 296 },
  ]);
  assert.deepEqual(marksAt(at, first, 3), [
    { kind: 'pointer', at, text: null },
    { kind: 'step', at: first, number: 3, text: null },
  ]);
  assert.deepEqual(marksAt(at, undefined, 3), [{ kind: 'pointer', at, text: null }]);
});

test('before the question of the system the user reads which code it has, and who gets the picture', async () => {
  const guided = { step: step({ text: 'Save the page' }), place: 2, level: 'click' };
  const asked = [];
  const answering = (answer, isBusy = false) => ({
    request: (question) => {
      asked.push(question);
      return isBusy ? null : { answer: Promise.resolve(answer) };
    },
  });
  const signal = new AbortController().signal;
  const allow = (answer, more = {}, isBusy = false) => allowLook(answering(answer, isBusy), { step: guided, app: 'Notes', goesTo: null, code: '123', ...more }, more.signal ?? signal);
  await allow('yes');
  await allow('yes', { goesTo: 'Claude Code' });
  const [{ title, answers, details }, second] = asked;
  assert.deepEqual([title, answers, details.map(({ label }) => label)], ['Look at "Notes" once?', 'click', ['Then your Mac asks', 'Step 2', 'It does', 'Who looks']]);
  assert.match(details[0].value, /the code 123/);
  assert.match(details[3].value, /stays on this computer/);
  assert.match(second.details[3].value, /^Claude Code\. .* go to its model/);
  await assert.rejects(allow('no'), saying(/You said no/));
  await assert.rejects(allow('timeout'), saying(/no answer/));
  await assert.rejects(allow('cancelled', { signal: AbortSignal.abort() }), Refusal);
  await assert.rejects(allow('yes', {}, true), saying(/Another question of the voice/));
});
