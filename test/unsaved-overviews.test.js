// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An Overview that was composed and not saved (src/main/app/unsaved-overviews.ts): its page asks the user before its window
// closes, the app quits or an update is installed, and the app asks before the page is loaded again (unsaved-close.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const paths = require('../testing/paths');

const { UnsavedClose } = require(paths.file('src/main/app/unsaved-close'));
const { UnsavedOverviews } = require(paths.file('src/main/app/unsaved-overviews'));

const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });
const eventOf = () => {
  const event = {
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  return event;
};

/** Pages in windows; `say` is what a page sends, `close` a click on the window's close button. */
function world(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ipcMain = new EventEmitter();
  const page = ({ hasWindow = true } = {}) => {
    const win = Object.assign(new EventEmitter(), {
      closes: 0,
      shown: 0,
      gone: false,
      isDestroyed: () => win.gone,
      close() {
        win.closes += 1;
      },
      show() {
        win.shown += 1;
      },
    });
    const contents = Object.assign(new EventEmitter(), { sent: [], win: hasWindow ? win : null, send: (channel) => contents.sent.push(channel), getType: () => 'window' });
    return Object.assign(contents, {
      say: (channel, value) => ipcMain.emit(channel, { sender: contents }, value),
      compose: () => ipcMain.emit('set-overview-unsaved', { sender: contents }, true),
      close: () => {
        const event = eventOf();
        win.emit('close', event);
        return event.defaultPrevented;
      },
      window: win,
    });
  };
  return { ipcMain, page, windowOf: (contents) => contents.win, overviews: new UnsavedOverviews(ipcMain, (contents) => contents.win), pass: (ms) => t.mock.timers.tick(ms) };
}

test('a window whose Overview is not saved closes once its page has asked the user', async (t) => {
  const { page, overviews } = world(t);
  const one = page();
  one.compose();
  one.compose();
  assert.deepEqual([overviews.has(one), overviews.anyUnsaved()], [true, true]);
  assert.equal(one.close(), true, 'it is held');
  assert.equal(one.close(), true);
  assert.deepEqual(one.sent, ['overview-close-asked'], 'and the page asks once');
  one.say('answer-overview-close', 'asking');
  one.say('answer-overview-close', false);
  await soon();
  assert.deepEqual([one.window.closes, overviews.has(one)], [0, true], 'the user keeps it');
  one.close();
  one.say('answer-overview-close', true);
  await soon();
  assert.deepEqual([one.window.closes, overviews.has(one), one.close()], [1, false, false]);
  one.compose();
  one.say('set-overview-unsaved', false);
  assert.deepEqual([overviews.anyUnsaved(), one.close()], [false, false], 'saved: nothing is asked');
  one.compose();
  const hidden = { defaultPrevented: true, preventDefault: () => assert.fail('it stays already') };
  one.window.emit('close', hidden);
  assert.equal(one.sent.length, 2);
});

test('a page that hangs has ten seconds to say that it got the question; the user has as long as it takes', async (t) => {
  const { page, pass } = world(t);
  const [hung, asking] = [page(), page()];
  for (const one of [hung, asking]) {
    one.compose();
    one.close();
  }
  asking.say('answer-overview-close', 'asking');
  pass(9999);
  await soon();
  assert.equal(hung.window.closes, 0);
  pass(1);
  await soon();
  assert.equal(hung.window.closes, 1);
  pass(60 * 60_000);
  await soon();
  assert.equal(asking.window.closes, 0);
  asking.window.gone = true;
  asking.say('answer-overview-close', true);
  await soon();
  assert.equal(asking.window.closes, 0, 'its window went meanwhile');
});

test('a page that is gone or is loaded again has nothing unsaved, and holds nothing', async (t) => {
  const { page, overviews } = world(t);
  for (const [event, details] of [['destroyed'], ['render-process-gone'], ['did-start-navigation', { isMainFrame: true, isSameDocument: false }]]) {
    const one = page();
    one.compose();
    one.close();
    one.emit(event, details);
    await soon();
    assert.deepEqual([overviews.has(one), one.window.closes], [false, 1], event);
  }
  const still = page();
  still.compose();
  for (const details of [
    { isMainFrame: false, isSameDocument: false },
    { isMainFrame: true, isSameDocument: true },
  ])
    still.emit('did-start-navigation', details);
  assert.equal(overviews.has(still), true, 'a frame inside it or a place in the page');
  still.say('answer-overview-close', true);
  assert.equal(overviews.has(still), true, 'an answer that nobody asked for');
});

test('before the app goes every page asks in turn, with its window in front, until one is kept', async (t) => {
  const { page, overviews } = world(t);
  assert.equal(await overviews.settle(), true);
  const [one, two, three] = [page(), page({ hasWindow: false }), page()];
  for (const each of [one, two, three]) each.compose();
  const settling = overviews.settle();
  assert.deepEqual([one.window.shown, one.sent.length, two.sent.length], [1, 1, 0]);
  one.say('answer-overview-close', true);
  await soon();
  assert.equal(two.sent.length, 1, 'one that has no window any more asks too');
  two.say('answer-overview-close', false);
  assert.equal(await settling, false);
  assert.deepEqual([three.sent, overviews.has(one), overviews.has(two), overviews.has(three)], [[], false, true, true]);
});

/** What main.ts makes of it: the quit, an update, and a page that is loaded again. */
function closing(t) {
  const made = world(t);
  const app = Object.assign(new EventEmitter(), {
    quits: 0,
    quit() {
      app.quits += 1;
    },
  });
  const state = { answer: [], asked: [], failed: [], stays: 0 };
  const close = new UnsavedClose({
    app,
    ipcMain: made.ipcMain,
    windowOf: made.windowOf,
    mainWindow: () => null,
    stay: () => {
      state.stays += 1;
    },
    drafts: { failed: () => state.failed },
    dialog: {
      showMessageBoxSync: (...args) => {
        state.asked.push(args.at(-1).message);
        return state.answer.shift() ?? 0;
      },
    },
    untitled: { anyUnsaved: () => false, settle: async () => true, hear() {} },
  });
  const one = made.page();
  one.compose();
  return { ...made, app, state, close, one };
}

test('a quit and an update wait for the Overview that is not saved', async (t) => {
  const { app, state, close, one } = closing(t);
  assert.equal(close.mayQuit(eventOf()), false);
  one.say('answer-overview-close', false);
  await soon();
  assert.deepEqual([app.quits, state.stays], [0, 1]);
  let installs = 0;
  const installing = close.thenInstall(() => {
    installs += 1;
  });
  await soon();
  one.say('answer-overview-close', false);
  await installing;
  assert.equal(installs, 0);
  close.mayQuit(eventOf());
  await soon();
  one.say('answer-overview-close', true);
  await soon();
  assert.equal(app.quits, 1);
  assert.equal(close.mayQuit(eventOf()), true);
});

test('a page that is loaded again cannot wait: the app asks at once, and about the drafts that were not kept too', (t) => {
  const { app, state, one } = closing(t);
  app.emit('web-contents-created', {}, one);
  const reload = (answers, failed = []) => {
    Object.assign(state, { answer: answers, asked: [], failed });
    const event = eventOf();
    one.emit('will-prevent-unload', event);
    return [event.defaultPrevented, state.asked.length];
  };
  assert.deepEqual(reload([0]), [false, 1]);
  assert.equal(state.asked[0], 'The Overview has changes that are not saved');
  assert.deepEqual(reload([1]), [true, 1]);
  assert.deepEqual(reload([1, 0], ['a.md']), [false, 2]);
  assert.deepEqual(reload([1, 1], ['a.md']), [true, 2]);
});
