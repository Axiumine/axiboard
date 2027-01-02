// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands in the prompt of a session (src/main/app/prompt-line.ts) and what a Chat and a phone are told of it before
// they send (prompt-claim.ts, ipc/terminals.ts): nothing is sent that nobody saw. The delivery and the writes are the
// real ones; the clock is fake.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createSquadDelivery } = require(paths.file('src/main/squad-delivery.ts'));
const { withSendNow } = require(paths.file('src/main/send-now.ts'));
const { createDraftInto } = require(paths.file('src/main/app/draft-into.ts'));
const { register: registerTerminals } = require(paths.file('src/main/ipc/terminals.ts'));
const { createRemoteApi } = require(paths.file('src/main/remote-api.ts'));
const { claimPrompt, holdDraft, isMessageComing, noteWrite, unseenByPhone, wouldBeAlone } = require(paths.file('src/main/app/prompt-line.ts'));

const turn = () => new Promise((resolve) => setImmediate(resolve));
const pasted = (text) => `\u001b[200~${text}\u001b[201~`;
const PHONE = { device: { id: 'phone-1' } };

/** One session with its terminal, which goes to work at an Enter; what types into it; and the phone's way in. */
function world(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  const state = { live: true, busy: false, attention: false, exited: false, channel: 'terminal' };
  const written = [];
  const session = {
    pty: {
      write(data) {
        written.push(data);
        if (data === '\r') state.busy = true;
      },
      resize() {},
    },
  };
  const activeSessions = new Map([
    ['over', { exited: true, pty: session.pty }],
    ['live', session],
  ]);
  const options = { stateOf: () => state, write() {}, confirmIdle: async () => true, sendPrompt: async () => 'sent', findPrompt: async () => 'found', newMessageId: () => 'm' };
  const delivery = withSendNow(createSquadDelivery(options), options);
  const handlers = new Map();
  registerTerminals({ handle: (channel, run) => handlers.set(channel, run), on: (channel, run) => handlers.set(channel, run) }, { activeSessions, squadDelivery: delivery });
  const api = createRemoteApi({ getHandler: (channel) => ({ fn: handlers.get(channel) }) });
  /** Let `ms` pass, a little at a time, with what each moment starts. */
  const wait = async (ms) => {
    for (let left = ms; left > 0; left -= 10) {
      t.mock.timers.tick(Math.min(10, left));
      for (let i = 0; i < 5; i++) await turn();
    }
  };
  const draftInto = createDraftInto({ activeSessions, delivery });
  const type = (data) => handlers.get('terminal-input')({}, 'live', data);
  const phone = (data, client = PHONE) => api.call('terminal-input', ['live', data], client);
  const claim = async (seen = null, drop = false) => {
    const answer = handlers.get('claim-prompt')({}, 'live', seen, drop);
    await wait(100);
    return answer;
  };
  const draft = async (text) => {
    const put = draftInto('live', text);
    await wait(2500);
    return put;
  };
  return { state, written, session, delivery, wait, draftInto, draft, type, phone, claim, handlers, activeSessions };
}

test('a message whose Enter is still to come is waited for, also from a phone far away', async (t) => {
  const all = world(t);
  await all.phone('Look at this');
  setTimeout(() => all.phone('\r'), 1800);
  assert.equal(await all.draft('the comments'), 'not-ready');
  assert.deepEqual(all.written, ['Look at this', '\r']);
});

test('a message that does not end gets no draft, until it is given up', async (t) => {
  const all = world(t);
  all.type(pasted('half a message'));
  assert.equal(await all.draft('x'), 'typing');
  await all.wait(10_000);
  assert.equal(await all.draft('x'), 'added');
});

test('a Chat Enter and p at the same moment: whichever comes first, the comments do not leave unseen', async (t) => {
  const first = world(t);
  // The Chat asks first: the draft finds the message on its way.
  assert.deepEqual(await first.claim(), { waiting: null });
  assert.equal(await first.draft('the comments'), 'typing');
  assert.deepEqual(first.written, []);
});

test('with comments in the prompt the Chat hears of them, and the message goes with them only when it says it saw them', async (t) => {
  const all = world(t);
  assert.equal(await all.draft('the comments'), 'put');
  assert.deepEqual(await all.claim(), { waiting: { text: 'the comments', canDrop: false } });
  assert.deepEqual(await all.claim('older words'), { waiting: { text: 'the comments', canDrop: false } });
  // Nothing is taken out of a prompt that may hold more than was put there.
  assert.deepEqual(await all.claim('the comments', true), { waiting: { text: 'the comments', canDrop: false } });
  assert.equal(all.written.length, 1);
  assert.deepEqual(await all.claim('the comments'), { waiting: null });
  assert.equal(all.written.at(-1), pasted('\n'), 'the message starts on a line of its own');
  all.type('hi there');
  all.type('\r');
  assert.deepEqual(await all.claim(), { waiting: null });
});

test('after an Enter, a draft is all the prompt holds, and the message can go without it', async (t) => {
  const all = world(t);
  all.type('\r');
  all.state.busy = false;
  assert.equal(await all.draft('first'), 'put');
  assert.equal(await all.draft('second'), 'added');
  assert.deepEqual(await all.claim(), { waiting: { text: 'first\nsecond', canDrop: true } });
  all.written.length = 0;
  assert.deepEqual(await all.claim('first\nsecond', true), { waiting: null });
  assert.equal(all.written.length, 1);
  assert.ok(all.written[0].startsWith('\u0005\u007f'));
  assert.ok(all.written[0].length > 'first\nsecond'.length);
  assert.equal(all.delivery.hasDraft('live'), false);
  assert.deepEqual(await all.claim(), { waiting: null });
});

test('a session that is not there has nothing waiting, and a terminal that refuses the keys is not waited on', async (t) => {
  const all = world(t);
  assert.deepEqual(await all.handlers.get('claim-prompt')({}, 'nobody', null, false), { waiting: null });
  assert.deepEqual(await all.handlers.get('claim-prompt')({}, 'over', null, false), { waiting: null });
  await all.draft('the comments');
  t.mock.method(console, 'warn', () => {});
  all.session.pty.write = () => {
    throw new Error('closed');
  };
  assert.deepEqual(await all.handlers.get('claim-prompt')({}, 'live', 'the comments', false), { waiting: null });
});

test('an older phone is told what waits in the prompt before anything of it leaves, and then it goes', async (t) => {
  const all = world(t);
  await all.draft(`the review\n${'x'.repeat(400)}`);
  const refused = await all.phone('hi there');
  assert.match(refused.error, /^Not typed: the prompt of this session holds text that was not sent: “the review x+…”\. Look at the terminal\./);
  assert.equal(all.written.length, 1);
  // The same phone again: it was told. Another one is told too, and a lone Enter of it is held.
  assert.deepEqual(await all.phone('hi there'), { result: null });
  assert.match((await all.phone('\r', { device: { id: 'phone-2' } })).error, /not sent/);
  assert.deepEqual(await all.phone('\r'), { result: null });
  assert.deepEqual(all.written.slice(1), ['hi there', '\r']);
});

test('a phone is told again after a while; its single keys, and what the computer types, pass', async (t) => {
  const all = world(t);
  await all.draft('the comments');
  assert.deepEqual(await all.phone('\u001b'), { result: null });
  assert.deepEqual(await all.phone('y'), { result: null });
  assert.ok((await all.phone(pasted('a'))).error);
  await all.wait(60_000);
  assert.ok((await all.phone(pasted('a'))).error);
  all.type(pasted('typed at the computer'));
  // With no client named, as the terminal interface of this process.
  assert.equal(all.written.at(-1), pasted('typed at the computer'));
});

test('while the CLI asks something, a key answers that: the draft is still at the prompt, and no key goes in for it', async (t) => {
  const all = world(t);
  all.type('\r');
  all.state.busy = false;
  assert.equal(await all.draft('the comments'), 'put');
  // A turn that began by itself asks a permission: nothing takes the draft out, or puts a line after it.
  all.session._needsAttention = true;
  all.written.length = 0;
  assert.deepEqual(await all.claim(), { waiting: { text: 'the comments', canDrop: false } });
  assert.deepEqual(await all.claim('the comments', true), { waiting: { text: 'the comments', canDrop: false } });
  assert.deepEqual(await all.claim('the comments'), { waiting: null });
  assert.deepEqual(all.written, []);
  // The user answers it with Enter, at the computer or from a phone.
  all.type('\r');
  assert.deepEqual(await all.phone('\r'), { result: null });
  // Answered: it is there still, and its title says so too when it is the title that asks.
  all.session._needsAttention = false;
  all.session._titleAttention = true;
  all.type('\r');
  all.session._titleAttention = false;
  assert.deepEqual(await all.claim(), { waiting: { text: 'the comments', canDrop: false } });
});

test('a paste too long for one write sends nothing, whichever of its pieces holds a new line', (t) => {
  t.mock.method(performance, 'now', () => 1000);
  const session = {};
  noteWrite(session, '\r');
  holdDraft(session, 'review', true);
  const long = 'x'.repeat(65_533);
  for (const piece of [`\u001b[200~${long}`, `\r${long}xx`, 'end\rof it\u001b[201~']) noteWrite(session, piece);
  assert.ok(claimPrompt(session, null, false).waiting, 'still there');
  noteWrite(session, '\r');
  assert.deepEqual(claimPrompt(session, null, false), { waiting: null, draft: '' });
});

test('what is written tells what the prompt holds', (t) => {
  t.mock.method(performance, 'now', () => 1000);
  const session = {};
  // Nothing is known of a session no Enter was seen on.
  assert.equal(wouldBeAlone(session), false);
  noteWrite(session, '\r');
  noteWrite(session, '\u001b[I');
  assert.equal(wouldBeAlone(session), true);
  // A terminal's own answers and single keys are no message; a new line inside a paste, or with Alt, sends nothing.
  for (const data of ['\u001b]11;rgb:0000/0000/0000\u001b\\', 'a', '\u001b\r', '\u001b[A']) {
    noteWrite(session, data);
    assert.equal(isMessageComing(session), false, JSON.stringify(data));
  }
  assert.equal(wouldBeAlone(session), false);
  holdDraft(session, 'review', false);
  for (const data of [pasted('one\rtwo'), '\u001b[200~cut\rshort', 'words']) {
    noteWrite(session, data);
    assert.equal(isMessageComing(session), true, JSON.stringify(data));
    assert.ok(claimPrompt(session, null, false).waiting, 'still there');
  }
  noteWrite(session, '\u0015');
  assert.equal(isMessageComing(session), false);
  noteWrite(session, '\u0003');
  assert.deepEqual(claimPrompt(session, null, false), { waiting: null, draft: '' });
  assert.equal(unseenByPhone(session, 'words', PHONE), null);
});
