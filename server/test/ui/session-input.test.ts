// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Typing into a session: never into one that asks something or does not run, and after a yes into one that is only marked
// as waiting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askedPermission, heldText, insertText, keyDoor, messageLine, pause, rekeyDoor, sendInto, shownPrompt, typedLine, typeInto } from '../../src/ui/session-input';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../support/fake-link';
import { fakeDialogs } from '../views/support/fakes';

const marked = [{ sessionId: 's1', attention: true }];
const plan = { type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'p1', name: 'ExitPlanMode', input: { plan: '# P' } }] } };
const permission = { callId: 'c', tool: 'Bash', text: 'ls' };

const engine = (answers: Answers = {}, options: FakeLinkOptions = {}) => createFakeLink({ 'get-session-states': marked, 'get-confirmations': [], 'get-asked-permission': null, 'read-session-tail': {}, 'terminal-input': null, ...answers }, options);

const into = { current: 's1', cli: 'Codex' };
const running = [{ sessionId: 's1' }];
const GONE = 'Not sent: the session is not running.';

test('a session that does not wait is typed into', async () => {
  for (const states of [running, [{ sessionId: 's1', attention: false, busy: true }]]) {
    const link = engine({ 'get-session-states': states });
    assert.equal(await insertText({ link, dialogs: fakeDialogs() }, into, ' hello '), true);
    assert.deepEqual(link.callsOf('terminal-input'), [['s1', '\u001b[200~hello\u001b[201~']]);
  }
  // A question of Axiboard's marks the session too, and nothing of it is answered by what is typed.
  const ours = engine({ 'get-confirmations': [{ id: 'c1', sessionId: 's1' }] });
  assert.equal(await insertText({ link: ours, dialogs: fakeDialogs() }, into, 'x'), true);
});

test('a session that does not run takes nothing: the computer would drop it without a word', async () => {
  for (const states of [[], null, [{ sessionId: 's1', exited: true }]]) {
    const dialogs = fakeDialogs();
    const link = engine({ 'get-session-states': states });
    assert.equal(await insertText({ link, dialogs }, into, 'x'), false);
    assert.deepEqual(dialogs.notices, [GONE]);
    assert.deepEqual(link.callsOf('terminal-input'), []);
  }
  // It ends while the user is asked about its mark.
  let reads = 0;
  const ended = engine({ 'get-session-states': () => (++reads > 1 ? [] : marked) });
  const dialogs = fakeDialogs(true);
  assert.equal(await insertText({ link: ended, dialogs }, into, 'x'), false);
  assert.deepEqual(dialogs.notices, [GONE]);
  // It ends between the text and its Enter.
  let later = 0;
  const gone = engine({ 'get-session-states': () => (++later > 1 ? [] : running) });
  const told = fakeDialogs();
  assert.equal(await sendInto({ link: gone, dialogs: told }, into, messageLine('hi'), () => Promise.resolve()), false);
  assert.equal(gone.callsOf('terminal-input').length, 1);
  assert.deepEqual(told.notices, ['Typed, not sent: the session ended.']);
});

test("a permission asked while Axiboard's own question is open holds it too", async () => {
  const link = engine({ 'get-confirmations': [{ id: 'c1', sessionId: 's1' }], 'get-asked-permission': permission });
  const dialogs = fakeDialogs();
  assert.equal(await insertText({ link, dialogs }, into, 'x'), false);
  assert.deepEqual(dialogs.notices, [heldText('Codex')]);
});

test('with a permission or a question open nothing is typed, and it is said', async () => {
  for (const answers of [{ 'get-asked-permission': permission }, { 'read-session-tail': { entries: [plan] } }]) {
    const link = engine(answers);
    const dialogs = fakeDialogs();
    assert.equal(await insertText({ link, dialogs }, into, 'yes'), false);
    assert.deepEqual(dialogs.notices, [heldText('Codex')]);
    assert.deepEqual(link.callsOf('terminal-input'), []);
    assert.equal(dialogs.asked.length, 0);
  }
  const old = engine({ 'read-session-entries': { entries: [plan] } }, { missing: ['read-session-tail'] });
  const dialogs = fakeDialogs();
  assert.equal(await insertText({ link: old, dialogs }, { current: 's1' }, 'yes'), false);
  assert.deepEqual(dialogs.notices, [heldText('the CLI')]);
});

test('a mark alone holds it until the user says to type', async () => {
  const link = engine({}, { missing: ['get-confirmations'] });
  const no = fakeDialogs();
  assert.equal(await insertText({ link, dialogs: no }, into, 'x'), false);
  assert.equal(no.asked[0]?.title, 'Is it still asking?');
  assert.equal(no.asked[0].asked['danger'], true);
  assert.deepEqual(no.notices, []);
  assert.equal(await insertText({ link, dialogs: fakeDialogs(true) }, into, 'x'), true);
  assert.equal(link.callsOf('terminal-input').length, 1);
  // What cannot be read of the question leaves the mark to hold.
  const dark = engine({ 'read-session-tail': () => Promise.reject(new Error('gone')) });
  const asked = fakeDialogs();
  assert.equal(await insertText({ link: dark, dialogs: asked }, into, 'x'), false);
  assert.equal(asked.asked.length, 1);
});

test('a question that opened while the user was asked holds it', async () => {
  let reads = 0;
  const link = engine({ 'get-asked-permission': () => (++reads > 1 ? permission : null) });
  const dialogs = fakeDialogs(true);
  assert.equal(await insertText({ link, dialogs }, into, 'x'), false);
  assert.deepEqual(dialogs.notices, [heldText('Codex')]);
  assert.deepEqual(link.callsOf('terminal-input'), []);
});

test('what the computer refuses is said', async () => {
  const link = engine({ 'get-session-states': running, 'terminal-input': () => Promise.reject(new Error('not allowed')) });
  const dialogs = fakeDialogs();
  assert.equal(await typeInto({ link, dialogs }, into, (write) => write('\u001b')), false);
  assert.deepEqual(dialogs.notices, ['not allowed']);
});

test('a line is typed, then Enter, unless the session asks something by then', async () => {
  const waits: number[] = [];
  const wait = (ms: number) => Promise.resolve(waits.push(ms));
  const free = engine({ 'get-session-states': running });
  assert.equal(await sendInto({ link: free, dialogs: fakeDialogs() }, into, messageLine('hi'), wait), true);
  assert.deepEqual(
    free.callsOf('terminal-input').map((call) => call[1]),
    ['\u001b[200~hi\u001b[201~', '\r'],
  );
  assert.deepEqual(waits, [80]);
  // Marked by the time of Enter, and it was not when the text went in.
  let reads = 0;
  const late = engine({ 'get-session-states': () => (++reads > 1 ? marked : running) });
  const told = fakeDialogs();
  assert.equal(await sendInto({ link: late, dialogs: told }, into, typedLine('go  '), wait), false);
  assert.deepEqual(
    late.callsOf('terminal-input').map((call) => call[1]),
    ['go'],
  );
  assert.match(told.notices[0] ?? '', /Typed, not sent/);
  // Asking by the time of Enter, whatever was said before.
  let asked = 0;
  const asking = engine({ 'get-asked-permission': () => (++asked > 2 ? permission : null) });
  assert.equal(await sendInto({ link: asking, dialogs: fakeDialogs(true) }, into, messageLine('hi'), wait), false);
  assert.equal(asking.callsOf('terminal-input').length, 1);
  // The user said to type over the mark: the mark that stays does not hold Enter.
  const stale = engine();
  assert.equal(await sendInto({ link: stale, dialogs: fakeDialogs(true) }, into, messageLine('hi')), true);
  assert.equal(stale.callsOf('terminal-input').length, 2);
});

test('a message is pasted, without control characters, and the files that go with it after it', () => {
  assert.deepEqual(messageLine('a\u0001b\n\tc'), { writes: ['\u001b[200~ab\n\tc\u001b[201~'], enterAfterMs: 80 });
  assert.deepEqual(messageLine('look  ', ['/a b.png']), { writes: ['\u001b[200~look \u001b[201~', "\u001b[200~'/a b.png'\u001b[201~"], enterAfterMs: 300 });
  assert.deepEqual(messageLine('', ['/c']), { writes: ['\u001b[200~/c\u001b[201~'], enterAfterMs: 300 });
});

test('the question shown and the permission asked, each by itself', async () => {
  assert.equal(await shownPrompt(engine({ 'read-session-tail': { entries: [plan] } }), 's1'), 'p1');
  assert.equal(await shownPrompt(engine(), 's1'), null);
  assert.equal(await askedPermission(engine({ 'get-asked-permission': permission }), 's1'), true);
  await pause(1);
});

const KEPT = 'Keys typed just after the change were not sent.';
const answered = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** What writes something, among the keys the tests press: the rest are arrows, Enter and the like. */
const writing = (key: string): boolean => key === '' || key === 'space' || key.length === 1 || key === 'shift+a';

/** The door of a terminal's keys, with the keys heard as the test says: an Enter brought the keyboard there. */
function door(answers: Answers = {}) {
  const heard = { presses: 1, key: 'return', text: false, repeats: false, clicked: false, prefixed: false, wrote: false };
  let now = 0;
  const dialogs = fakeDialogs();
  const link = engine(answers);
  const sent: string[] = [];
  const shows: boolean[] = [];
  const made = keyDoor({ link, dialogs }, 's1', heard, { now: () => now, shows: (shut) => shows.push(shut) });
  const later = (ms: number): void => {
    now += ms;
  };
  /** A key `ms` after what came before; '' for a paste. */
  const type = (key: string, ms = 50): void => {
    later(ms);
    heard.presses += 1;
    heard.key = key;
    heard.text = writing(key);
    heard.clicked = false;
    heard.prefixed = false;
    made.type(() => sent.push(key));
  };
  const shut = (): boolean => shows.at(-1) === true;
  return { made, heard, later, type, sent, dialogs, link, shut };
}

test('what is written into a session that waits shuts the door: no Enter, digit or y passes, however long the pause', async () => {
  for (const written of ['r', 'y', 'shift+a', 'space', '']) {
    const { made, type, sent, shut } = door();
    made.came();
    type(written);
    await answered();
    for (const key of ['return', 'kpenter', '1', 'y', 'backspace']) type(key, 5000);
    assert.deepEqual([sent, shut()], [[], true], written);
  }
});

test('a key that writes and brought the keyboard shuts the door of a session that waits from the start', async () => {
  for (const key of ['t', 's', '3', 'space', '']) {
    const { made, heard, type, sent, dialogs, shut } = door();
    Object.assign(heard, { key, text: true });
    made.came();
    await answered();
    // Said before anything is typed here.
    assert.equal(shut(), true, key);
    for (const typed of ['return', '1', 'y', 'shift+tab', 'tab', 'return']) {
      type(typed, 5000);
      if (typed === 'shift+tab') assert.deepEqual([sent, shut()], [[], true]);
    }
    // Tab opened it, and went nowhere.
    assert.deepEqual([sent, shut(), dialogs.notices], [['return'], false, []], key);
  }
});

test('what is typed before the session is known to wait is held by the same door', async () => {
  const { made, heard, type, sent, shut } = door();
  Object.assign(heard, { key: 't', text: true });
  made.came();
  type('return', 10);
  type('down', 10);
  type('return', 10);
  await answered();
  // The arrow opened it, and went nowhere: the Enter gives the choice that was on screen.
  assert.deepEqual([sent, shut()], [['return'], false]);
});

test('the key after the prefix brought no keyboard by writing: the door waits for a breath', async () => {
  const { made, heard, type, sent, shut } = door();
  Object.assign(heard, { key: 't', text: true, prefixed: true });
  made.came();
  await answered();
  assert.equal(shut(), false);
  type('return', 1000);
  assert.deepEqual(sent, ['return']);
});

test('Shift+Tab, a yes to every edit, and the other keys a prompt answers to pass through an open door alone', async () => {
  const keys = ['shift+tab', 'ctrl+e', 'ctrl+y', 'ctrl+tab', 'alt+tab', 'shift+return', 'ctrl+a'];
  const closed = door();
  closed.made.came();
  await answered();
  for (const key of keys) closed.type(key, 5000);
  assert.deepEqual([closed.sent, closed.shut()], [[], false]);
  // Nor once it is shut.
  closed.type('a');
  for (const key of keys) closed.type(key, 5000);
  assert.deepEqual([closed.sent, closed.shut()], [[], true]);
  closed.type('up');
  for (const key of keys) closed.type(key);
  assert.deepEqual(closed.sent, keys);
});

test("a session that waits for Axiboard's own question alone is typed into; one that asks both is not", async () => {
  const ours = { 'get-confirmations': [{ id: 'c1', sessionId: 's1' }] };
  const alone = door(ours);
  Object.assign(alone.heard, { key: 't', text: true });
  alone.made.came();
  alone.type('y');
  await answered();
  alone.type('return');
  assert.deepEqual([alone.sent, alone.shut()], [['y', 'return'], false]);
  const both = door({ ...ours, 'get-asked-permission': permission });
  both.made.came();
  await answered();
  both.type('y');
  both.type('return', 5000);
  both.made.recheck();
  await answered();
  assert.deepEqual([both.sent, both.shut()], [[], true]);
  // Its own question answered, the other stays: the door opens.
  both.link.answer('get-asked-permission', null);
  both.made.recheck();
  await answered();
  assert.equal(both.shut(), false);
});

test('a door shut for good is opened by an arrow, which is not sent, or by the mouse; an Escape passes and leaves it shut', async () => {
  for (const act of ['up', 'down', 'left', 'right', 'shift+up']) {
    const { made, type, sent, shut, dialogs } = door();
    made.came();
    type('t');
    type('h');
    await answered();
    type('escape', 10);
    type('return', 5000);
    assert.deepEqual([sent, shut()], [['escape'], true]);
    type(act, 10);
    type('return', 10);
    assert.deepEqual([sent, shut(), dialogs.notices], [['escape', 'return'], false, []], act);
    // Once open, the arrows are the CLI's.
    type(act, 10);
    assert.deepEqual(sent, ['escape', 'return', act]);
  }
  const clicked = door();
  clicked.made.came();
  clicked.type('h');
  await answered();
  clicked.made.acted();
  clicked.type('y', 10);
  assert.deepEqual([clicked.sent, clicked.shut()], [['y'], false]);
  // What the terminal makes of the mouse, as the arrows of a wheel, comes with no key.
  const wheel = door();
  wheel.made.came();
  wheel.type('h');
  await answered();
  wheel.heard.clicked = true;
  wheel.made.type(() => wheel.sent.push('wheel'));
  assert.deepEqual([wheel.sent, wheel.shut()], [['wheel'], false]);
});

test('with nothing written, after a breath an Enter, an Escape, a digit, an arrow or tab answers; before it they are dropped and said', async () => {
  for (const key of ['return', 'kpenter', 'escape', '1', 'shift+2', 'up', 'tab']) {
    const { made, type, sent, dialogs } = door();
    made.came();
    await answered();
    type(key, 999);
    assert.deepEqual([sent, dialogs.notices], [[], [KEPT]], key);
    type(key, 1);
    type('y', 10);
    assert.deepEqual(sent, [key, 'y'], key);
  }
});

test('a key held down and a key of no answer leave the door closed, and it is not shut by them', async () => {
  const { made, heard, type, sent, shut } = door();
  made.came();
  await answered();
  heard.repeats = true;
  type('return', 2000);
  heard.repeats = false;
  type('backspace');
  type('pageup');
  assert.deepEqual([sent, shut()], [[], false]);
  type('return');
  assert.deepEqual(sent, ['return']);
});

test('the breath counts from when the terminal has the keyboard, not from the key that asked for it', async () => {
  const { made, later, type, sent } = door();
  later(5000);
  made.came();
  await answered();
  type('return', 10);
  assert.deepEqual(sent, []);
});

test('a session that waits for nothing gets all of it, in order, and one that came by the mouse at once', async () => {
  for (const states of [running, [{ sessionId: 's1', attention: true, exited: true }], null]) {
    const { made, type, sent, dialogs, shut } = door({ 'get-session-states': states });
    made.came();
    type('l');
    type('s');
    await answered();
    type('return');
    assert.deepEqual([sent, dialogs.notices, shut()], [['l', 's', 'return'], [], false]);
  }
  const clicked = door();
  clicked.heard.clicked = true;
  clicked.made.came();
  clicked.heard.clicked = false;
  clicked.type('y');
  clicked.made.acted();
  assert.deepEqual([clicked.sent, clicked.link.callsOf('get-session-states')], [['y'], []]);
});

test('what comes with no key of its own, as the release of the one that brought the keyboard, is not sent', async () => {
  const { made, sent } = door();
  made.came();
  made.type(() => sent.push('release'));
  await answered();
  made.type(() => sent.push('release'));
  assert.deepEqual(sent, []);
});

test('a session that waits no more has its door open, and what was dropped stays dropped', async () => {
  const { made, type, sent, link, shut } = door();
  made.recheck();
  made.came();
  made.recheck();
  type('h');
  await answered();
  made.recheck();
  await answered();
  assert.equal(shut(), true);
  link.answer('get-session-states', running);
  made.recheck();
  await answered();
  assert.equal(shut(), false);
  type('return');
  const reads = link.callsOf('get-session-states').length;
  made.recheck();
  assert.deepEqual([sent, link.callsOf('get-session-states').length], [['return'], reads]);
});

test('what cannot be read of the session keeps the door closed, and an answer for a keyboard gone is for nothing', async () => {
  const unread = door({ 'get-session-states': () => Promise.reject(new Error('gone')) });
  unread.made.came();
  unread.type('y');
  await answered();
  assert.deepEqual([unread.sent, unread.shut()], [[], true]);
  const again = door({ 'get-session-states': running });
  again.made.came();
  again.type('y');
  again.made.came();
  await answered();
  assert.deepEqual([again.sent, again.shut()], [[], false]);
});

/** Another box for a session of the same link, as the one made anew when a terminal comes back. */
function another({ link, dialogs, heard }: ReturnType<typeof door>, sessionId = 's1') {
  const sent: string[] = [];
  const shows: boolean[] = [];
  const made = keyDoor({ link, dialogs }, sessionId, heard, { now: () => 10_000, shows: (shut) => shows.push(shut) });
  /** The keyboard comes with nothing of the user's: the last key heard is still the one it was. */
  const back = async (last: Partial<typeof heard> = {}): Promise<void> => {
    Object.assign(heard, { key: 'return', text: false, wrote: false, clicked: false, prefixed: false }, last);
    made.came();
    await answered();
  };
  const type = (key: string): void => {
    heard.presses += 1;
    Object.assign(heard, { key, text: writing(key), clicked: false });
    made.type(() => sent.push(key));
  };
  return { made, back, type, sent, shut: (): boolean => shows.at(-1) === true };
}

test('a shut door stays shut however the keyboard comes back: by an Enter heard meanwhile, a click elsewhere, a new box', async () => {
  const first = door();
  first.made.came();
  first.type('y');
  await answered();
  for (const last of [{}, { clicked: true }, { key: 'down' }, { key: ']', prefixed: true }]) {
    const box = another(first);
    await box.back(last);
    box.type('return');
    box.type('1');
    assert.deepEqual([box.sent, box.shut()], [[], true], JSON.stringify(last));
  }
  assert.equal(first.shut(), true);
});

test('what would shut a door is not lost with the keyboard that goes before the session is known to wait', async () => {
  const first = door();
  first.made.came();
  first.type('y');
  first.made.came();
  await answered();
  first.type('return', 5000);
  assert.deepEqual([first.sent, first.shut()], [[], true]);
  const wrote = door();
  Object.assign(wrote.heard, { key: 't', text: true });
  wrote.made.came();
  Object.assign(wrote.heard, { key: 'return', text: false });
  wrote.made.came();
  await answered();
  wrote.type('return', 5000);
  assert.deepEqual([wrote.sent, wrote.shut()], [[], true]);
});

test('a door opened by an arrow, or whose session waits no more, is shut no longer', async () => {
  for (const open of ['arrow', 'answered']) {
    const first = door();
    first.made.came();
    first.type('y');
    await answered();
    if (open === 'arrow') first.type('up');
    else {
      first.link.answer('get-session-states', running);
      first.made.recheck();
      await answered();
      first.link.answer('get-session-states', marked);
    }
    const box = another(first);
    await box.back();
    assert.equal(box.shut(), false, open);
  }
});

test('a session that takes another id keeps its door shut', async () => {
  const first = door();
  first.made.came();
  first.type('y');
  await answered();
  rekeyDoor(first.link, 's1', 's2');
  rekeyDoor(first.link, 's3', 's4');
  first.link.answer('get-session-states', [
    { sessionId: 's2', attention: true },
    { sessionId: 's4', attention: true },
  ]);
  for (const [id, shut] of [
    ['s2', true],
    ['s4', false],
  ] as const) {
    const box = another(first, id);
    await box.back();
    assert.equal(box.shut(), shut, id);
  }
});
