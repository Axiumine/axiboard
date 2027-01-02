// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A draft put in the terminal of a session (src/main/app/draft-into.ts): never between a line someone else typed and
// its Enter, which would send both. The delivery of the squads and of Send now is the real one; the clock is fake.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { tempDir, write, repository } = require('./helpers/checks-repo');
const { activityDb } = require('./helpers/checks-activity');

const { wireChecks } = require(paths.file('src/main/app/checks-wiring.ts'));
const { createSquadDelivery } = require(paths.file('src/main/squad-delivery.ts'));
const { withSendNow } = require(paths.file('src/main/send-now.ts'));
const { createTypeIntoSession } = require(paths.file('src/main/app/terminal-io.ts'));
const { createDraftInto } = require(paths.file('src/main/app/draft-into.ts'));
const { wireAgentAsk } = require(paths.file('src/main/app/agent-ask-wiring.ts'));
const { register: registerTerminals } = require(paths.file('src/main/ipc/terminals.ts'));
const { sendLine } = require(paths.file('src/renderer/views/chat/send-line.ts'));
const { profilesWorld, link } = require('./helpers/agent-profiles-world');

const LINE = 'axiboard: message 0007 from reviewer. Run the read_messages tool.';
const turn = () => new Promise((resolve) => setImmediate(resolve));

/** One session with its terminal, which goes to work at an Enter, and what types into it. The clock is the test's. */
function world(t, { goesToWork = true } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(performance, 'now', () => Date.now());
  const state = { live: true, busy: false, attention: false, exited: false, channel: 'terminal' };
  const written = [];
  const session = {
    pty: {
      write(data) {
        written.push(data);
        if (data !== '\r' || !goesToWork) return;
        state.busy = true;
        delivery.onStateChange('live');
      },
      resize() {},
    },
  };
  const activeSessions = new Map([['live', session]]);
  const { typeIntoSession } = createTypeIntoSession(() => ({ activeSessions }));
  const options = { stateOf: () => state, write: typeIntoSession, confirmIdle: async () => true, sendPrompt: async () => 'sent', findPrompt: async () => 'found', newMessageId: () => 'm' };
  const delivery = withSendNow(createSquadDelivery(options), options);
  /** Let `ms` pass, a little at a time, with what each moment starts. */
  const wait = async (ms) => {
    for (let left = ms; left > 0; left -= 10) {
      t.mock.timers.tick(Math.min(10, left));
      for (let i = 0; i < 5; i++) await turn();
    }
  };
  return { state, written, session, activeSessions, delivery, wait, draftInto: createDraftInto({ activeSessions, delivery }) };
}

const pasted = (text) => `\u001b[200~${text}\u001b[201~`;

/** What the Chat of a window types, through the channel the windows use. */
function chatOf(t, { activeSessions, delivery }) {
  const listeners = new Map();
  registerTerminals({ handle() {}, on: (channel, run) => listeners.set(channel, run) }, { activeSessions, squadDelivery: delivery });
  const sendInput = (id, data) => listeners.get('terminal-input')({}, id, data);
  t.after(() => delete globalThis.window);
  globalThis.window = { api: { sendInput }, setTimeout: (...args) => setTimeout(...args) };
  return { sendLine, sendInput };
}

/** The checks as the app puts them together, on a branch with a weaker test. `asked()` resolves when a draft looks at the session. */
function checksOf(all) {
  const root = repository({ 'package.json': '{"scripts":{"test":"node --test"}}', 'test/a.test.js': "const assert = require('node:assert');\nassert.ok(value);\n" });
  write(root, { 'test/a.test.js': '\n' });
  const handlers = new Map();
  let look;
  const asked = new Promise((resolve) => (look = resolve));
  const { delivery } = all;
  wireChecks({
    ipcMain: { handle: (channel, run) => handlers.set(channel, run) },
    db: { DATA_DIR: tempDir(), database: activityDb(memoryDatabase()), getMeta: () => null, getCachedSessionInfo: () => null, getProject: () => null, listProjects: () => [], listProjectFolders: () => [] },
    agents: { store: { links: { linkOf: () => null }, get: () => null } },
    activeSessions: all.activeSessions,
    states: () => [{ sessionId: 'live', type: 'cli', exited: false, projectPath: root }],
    delivery: {
      canSendNow(id) {
        look();
        return delivery.canSendNow(id);
      },
      onUserInput: (id, data) => delivery.onUserInput(id, data),
    },
    contextOf: async () => ({}),
    onQuit: () => {},
    log: { error: () => {} },
  });
  return { asked, draft: () => handlers.get('draft-branch-findings')({}, 'live', 'type') };
}

test('a draft asked for between a squad line and its Enter is not in the prompt when the Enter comes', async (t) => {
  const all = world(t);
  const { asked, draft } = checksOf(all);
  all.delivery.enqueue('live', LINE);
  await all.wait(1500);
  assert.deepEqual(all.written, [LINE]);
  await all.wait(40);
  const answer = draft();
  await asked;
  await all.wait(40);
  // What the Enter sends is the line alone.
  assert.deepEqual(all.written, [LINE, '\r']);
  await all.wait(2500);
  assert.match((await answer).error, /working/);
  assert.deepEqual(all.written, [LINE, '\r']);
});

test('nor is the answer of an agent', async (t) => {
  const all = world(t);
  const { agents } = profilesWorld();
  const agent = agents.create({ name: 'Guide' });
  agents.store.links.linkSession(link('asked', agent.id, { how: 'asked', fromSessionId: 'live' }));
  const handlers = new Map();
  wireAgentAsk({
    ipcMain: { handle: (channel, run) => handlers.set(channel, run) },
    db: { DATA_DIR: tempDir(), getMeta: () => null, getCachedSessionInfo: () => ({ runtime: 'claude' }), getProject: () => null },
    agents,
    activeSessions: all.activeSessions,
    states: () => [],
    delivery: all.delivery,
    transcripts: { lastMessages: async (_row, count, fold) => fold([{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Add an index.' }] } }], count) },
    writeCopy: async () => ({ path: '/tmp/copy.md' }),
  });
  const sent = all.delivery.sendNow('live', 'Go on.');
  await all.wait(40);
  const answer = handlers.get('insert-agent-answer')(null, 'asked', 'type');
  await all.wait(2500);
  assert.equal(await sent, 'sent');
  assert.match((await answer).error, /working/);
  assert.deepEqual(all.written, ['Go on.', '\r']);
});

test('a message of the Chat with files presses Enter 300 ms later: the draft waits for that one too', async (t) => {
  const all = world(t);
  const sent = chatOf(t, all).sendLine('live', 'Look at this', '/tmp/a.png');
  await all.wait(50);
  const put = all.draftInto('live', 'the comments');
  await all.wait(2500);
  await sent;
  assert.equal(await put, 'not-ready');
  assert.deepEqual(all.written, ['Look at this ', pasted('/tmp/a.png'), '\r']);
});

test('the Chat of a window out of sight, whose Enter comes a second late, does not send the draft', async (t) => {
  const all = world(t);
  const { sendInput } = chatOf(t, all);
  sendInput('live', 'Look at this');
  setTimeout(() => sendInput('live', '\r'), 1000);
  const put = all.draftInto('live', 'the comments');
  await all.wait(2500);
  assert.equal(await put, 'not-ready');
  assert.deepEqual(all.written, ['Look at this', '\r']);
});

test('a terminal that is written to without end gets no draft, and that is said after two seconds', async (t) => {
  const all = world(t, { goesToWork: false });
  const { sendInput } = chatOf(t, all);
  let isOver = false;
  const type = () => {
    if (isOver) return;
    sendInput('live', 'x');
    setTimeout(type, 200);
  };
  type();
  let done = null;
  const put = all.draftInto('live', 'the comments').then((answer) => (done = answer));
  await all.wait(1000);
  assert.equal(done, null);
  await all.wait(1000);
  assert.equal(done, 'typing');
  isOver = true;
  await put;
  assert.ok(all.written.every((data) => data === 'x'));
});

test('a session that goes to work while the draft waits is at work, not being typed in', async (t) => {
  const all = world(t);
  const { sendInput } = chatOf(t, all);
  sendInput('live', 'x');
  setTimeout(() => (all.state.busy = true), 100);
  const put = all.draftInto('live', 'the comments');
  await all.wait(2500);
  assert.equal(await put, 'not-ready');
});

test('a process that was held gives the keys it has not read yet their time', async (t) => {
  const all = world(t);
  chatOf(t, all);
  all.delivery.sendNow('live', 'Go on.');
  // An Enter that a window sent in time and that is read only after the hold.
  const put = all.draftInto('live', 'the comments');
  await turn();
  const late = all.written.length;
  t.mock.timers.tick(900);
  assert.equal(all.written.slice(late).includes(pasted('the comments')), false);
  await all.wait(2500);
  assert.equal(await put, 'not-ready');
  assert.deepEqual(all.written, ['Go on.', '\r']);
});

test('a process that was held while a draft waited reads the Enter of a window before it puts the draft', async (t) => {
  const all = world(t);
  const { sendInput } = chatOf(t, all);
  sendInput('live', 'Go on.');
  await all.wait(50);
  const put = all.draftInto('live', 'the comments');
  await turn();
  // The wait is over and the process was held past it: what the window sent meanwhile is read only now.
  t.mock.timers.tick(1400);
  for (let i = 0; i < 5; i++) await turn();
  sendInput('live', '\r');
  await all.wait(2500);
  assert.deepEqual(all.written, ['Go on.', '\r']);
  // The two seconds a draft waits at most went by with the hold.
  assert.equal(await put, 'typing');
});

test('in a quiet session the draft is there at once, one paste with no Enter, and it holds what would join it', async (t) => {
  const all = world(t);
  assert.equal(await all.draftInto('live', 'one\r\u001b[201~\rtwo\nthree\u0003'), 'put');
  assert.deepEqual(all.written, [pasted('one[201~two\nthree')]);
  assert.equal(all.delivery.hasDraft('live'), true);
  all.delivery.enqueue('live', LINE);
  assert.equal(await all.delivery.sendNow('live', 'Go on.'), 'has-draft');
  await all.wait(30_000);
  assert.equal(all.written.length, 1);
  assert.ok(!all.written[0].includes('\r'));
});

test('a draft after text that is there already is said to be added, and two at once come one after the other', async (t) => {
  const all = world(t);
  const both = Promise.all([all.draftInto('live', 'first'), all.draftInto('live', 'second')]);
  await all.wait(2000);
  assert.deepEqual(await both, ['put', 'added']);
  assert.deepEqual(all.written, [pasted('first'), pasted('second')]);
});

test('a session that is not there, at work, or gone while the draft waited gets nothing', async (t) => {
  const all = world(t);
  assert.equal(await all.draftInto('other', 'x'), 'not-ready');
  all.state.attention = true;
  assert.equal(await all.draftInto('live', 'x'), 'not-ready');
  all.state.attention = false;
  createTypeIntoSession(() => all).typeIntoSession('live', '\u001b');
  const put = all.draftInto('live', 'x');
  all.activeSessions.set('live', { pty: { write: (data) => all.written.push(data) } });
  await all.wait(1000);
  assert.equal(await put, 'not-ready');
  assert.deepEqual(all.written, ['\u001b']);
});

test('a terminal that refuses the draft has none', async (t) => {
  const all = world(t);
  t.mock.method(console, 'warn', () => {});
  all.session.pty.write = () => {
    throw new Error('closed');
  };
  assert.equal(await all.draftInto('live', 'x'), 'not-ready');
  assert.equal(all.delivery.hasDraft('live'), false);
});
