// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Typing into a session: never into one that asks something or does not run, and after a yes into one that is only marked
// as waiting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askedPermission, heldText, insertText, keyDoor, messageLine, pause, sendInto, shownPrompt, typedLine, typeInto } from '../../src/ui/session-input';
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

/** The door of a terminal's keys, with the keys heard as the test says. A key brought the keyboard there, at 0. */
function door(answers: Answers = {}) {
  const heard = { presses: 1, at: 0, gap: Number.POSITIVE_INFINITY };
  let now = 0;
  const dialogs = fakeDialogs();
  const link = engine(answers);
  const sent: string[] = [];
  const made = keyDoor({ link, dialogs }, 's1', heard, () => now);
  const later = (ms: number): void => {
    now += ms;
  };
  /** A key `ms` after what came before. */
  const type = (data: string, ms = 50): void => {
    later(ms);
    heard.gap = now - heard.at;
    heard.at = now;
    heard.presses += 1;
    made.type(() => sent.push(data));
  };
  return { made, heard, later, type, sent, dialogs, link };
}

test('what is typed in the same breath as the key that brought the keyboard never reaches a session that waits', async () => {
  const { made, type, sent, dialogs } = door();
  made.came();
  type('r');
  type('y');
  await answered();
  type('\r');
  type('x', 999);
  assert.deepEqual([sent, dialogs.notices], [[], [KEPT, KEPT, KEPT]]);
  // After a pause it is an answer of its own, and what follows it goes as it is typed.
  type('1', 1000);
  type('2', 10);
  assert.deepEqual(sent, ['1', '2']);
});

test('a session that waits for nothing gets all of it, in order', async () => {
  for (const states of [running, [{ sessionId: 's1', attention: true, exited: true }], null]) {
    const { made, type, sent, dialogs } = door({ 'get-session-states': states });
    made.came();
    type('l');
    type('s');
    await answered();
    type('\r');
    assert.deepEqual([sent, dialogs.notices], [['l', 's', '\r'], []]);
  }
});

test('one who pauses first, or whose keyboard no key brought there, is not held at all', () => {
  const paused = door();
  paused.made.came();
  paused.type('1', 1000);
  assert.deepEqual([paused.sent, paused.link.callsOf('get-session-states')], [['1'], []]);
  // Drawn long after the key that asked for it.
  const slow = door();
  slow.later(1000);
  slow.made.came();
  slow.type('1', 10);
  assert.deepEqual(slow.sent, ['1']);
  // A press of the mouse since is on purpose.
  const clicked = door();
  clicked.made.came();
  clicked.heard.at = Number.NEGATIVE_INFINITY;
  clicked.made.type(() => clicked.sent.push('1'));
  assert.deepEqual(clicked.sent, ['1']);
});

test('what comes with no key of its own, as the release of the one that brought the keyboard, is not sent', async () => {
  const { made, sent } = door();
  made.came();
  made.type(() => sent.push('release'));
  await answered();
  assert.deepEqual(sent, []);
});

test('what cannot be read of the session holds the keys, and an answer for a keyboard gone is for nothing', async () => {
  const unread = door({ 'get-session-states': () => Promise.reject(new Error('gone')) });
  unread.made.came();
  unread.type('y');
  await answered();
  assert.deepEqual([unread.sent, unread.dialogs.notices], [[], [KEPT]]);
  const again = door({ 'get-session-states': running });
  again.made.came();
  again.type('y');
  again.made.came();
  await answered();
  assert.deepEqual([again.sent, again.dialogs.notices], [[], []]);
});
