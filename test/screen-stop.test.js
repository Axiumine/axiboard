// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A stop ends what is going on too: a question, a look, a drawing that is not
// there yet (src/main/screen/gate.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lookingWorld, saying } = require('../testing/screen-looks');
const { pictureOf } = require('../testing/screen-fakes');
const srcPaths = require('../testing/paths');

const { NotUnlocked } = require(srcPaths.file('src/main/screen/unlock'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

const ENDED = /cancelled|ended/;

test('a stop while the user is asked makes their yes one to nothing', async () => {
  const app = lookingWorld();
  let signal;
  app.state.yes = (_what, asked) => {
    ({ signal } = asked);
    app.looks.stop();
    return Promise.resolve();
  };
  await assert.rejects(app.look(), saying(ENDED));
  // The question itself is closed with it.
  assert.equal(signal.aborted, true);
  assert.deepEqual([app.looked, app.opened, app.looks.shots.count], [[], [], 0]);
});

test('a stop while the picture is taken throws it away, whatever is looked at', async () => {
  for (const [args, options, method] of [
    [{}, {}, 'lookAt'],
    [{ wholeScreen: true }, {}, 'lookAtDisplay'],
    [{}, { sees: 'user-picks' }, 'lookAtPicked'],
  ]) {
    const app = lookingWorld(options);
    if (args.wholeScreen) app.screen.picture = pictureOf(1920, 1080);
    const take = app.eyes[method];
    app.eyes[method] = (what) => {
      app.looks.stop();
      return take(what);
    };
    await assert.rejects(app.look(args), saying(ENDED), method);
    assert.equal(app.looks.shots.count, 0);
  }
});

test('a stop while the marks are checked leaves nothing drawn', async () => {
  const app = lookingWorld();
  const { shot } = await app.look();
  const { windows } = app.eyes;
  app.eyes.windows = () => {
    app.looks.stop();
    return windows();
  };
  await assert.rejects(app.looks.annotate(app.looker, { shot, marks: [{ kind: 'pointer', x: 5, y: 5 }] }), saying(ENDED));
  assert.equal(
    app.state.drawn.some((drawing) => drawing !== 'cleared'),
    false,
  );
});

test('after a stop everything can begin again', async () => {
  const app = lookingWorld();
  await app.look();
  app.looks.stop();
  assert.equal(app.looks.shots.count, 0);
  assert.equal((await app.look()).app, 'Firefox');
});

test('what sees is opened with the code the user read', async () => {
  const app = lookingWorld();
  const codes = [];
  app.state.yes = (_what, { code }) => {
    codes.push(code);
    return Promise.resolve();
  };
  app.screen.code = '417';
  await app.look();
  assert.deepEqual([codes, app.codes], [['417'], ['417']]);
});

test('a yes that the user did not unlock is taken back, and after two in a row they are left alone until they turn it off and on', async () => {
  const app = lookingWorld();
  const { open } = app.eyes;
  const cancel = () => Promise.reject(new NotUnlocked());
  const isAsked = async (reason) => {
    const before = app.state.asked.length;
    await assert.rejects(app.look(), saying(reason));
    return app.state.asked.length > before;
  };
  app.eyes.open = cancel;
  assert.equal(await isAsked(/did not unlock/), true);
  assert.deepEqual(app.state.taken, [{ kind: 'app', app: 'Firefox' }]);
  // Unlocked in between, it begins again from none; and what is not an answer of the user's is not counted.
  app.eyes.open = open;
  await app.look();
  app.eyes.open = () => Promise.reject(new Refusal('Not now.'));
  assert.equal(await isAsked(/Not now/), true);
  app.eyes.open = () => {
    app.looks.stop();
    return cancel();
  };
  assert.equal(await isAsked(/did not unlock/), true);
  app.eyes.open = cancel;
  await isAsked(/did not unlock/);
  await isAsked(/did not unlock/);
  assert.equal(await isAsked(/twice, so nobody looks at it now/), false);
  app.looks.reopen();
  app.eyes.open = open;
  assert.equal((await app.look()).app, 'Firefox');
});
