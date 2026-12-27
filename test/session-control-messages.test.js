// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Messages, status and claimed files, any call, show_ui and ui_reference, and the project's plan.
const srcPaths = require('../testing/paths');
const { MESSAGE_AT, createApp, NOT_IN_SQUAD, FAILED, createSquad } = require('./helpers/session-control-app');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TOOLS } = require(srcPaths.file('session-control-tools'));

// --- show_ui and ui_reference ---
const { uiGuide } = require(srcPaths.file('genui-source'));
const genUiStore = require(srcPaths.file('genui-store'));

// --- Messages (design 8) ---

const NO_TOOLS = "That session does not have Axiboard's tools, so it cannot read messages.";
const wakeLine = (number, from) => `axiboard: message ${number} from ${from}. Run the read_messages tool.`;
const send = (app, caller, to) => app.call(caller, 'send_message', { to, subject: 'Task: parser', body: 'Write the parser.' });

/** The lead (Claude), dev1 (Codex) and dev2 (OpenCode) that it started, docs that dev1 started, and one of another squad. */
function createMessagingSquad() {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  app.member('dev1', 'dev1', 'lead', { runtime: 'codex' });
  app.member('dev2', 'dev2', 'lead', { runtime: 'opencode' });
  app.member('docs', 'docs', 'dev1');
  app.outsider('stranger', 'stranger', null);
  return app;
}

test('send_message stores the message and wakes the session it is for with its number and sender only', async () => {
  const app = createMessagingSquad();
  assert.deepEqual(await send(app, 'lead', 'dev1'), { ok: true, value: { number: 1 } });
  assert.deepEqual(app.woken, [['dev1', 'axiboard: message 0001 from lead. Run the read_messages tool.']]);
  assert.deepEqual(app.notified, []);
  const message = { number: 1, from: 'lead', to: 'dev1', subject: 'Task: parser', at: '2026-12-02T10:00:00.000Z', body: 'Write the parser.' };
  assert.deepEqual(await app.call('dev1', 'read_messages', { peek: true }), { ok: true, value: [message] });
  assert.deepEqual(await app.call('dev1', 'read_messages'), { ok: true, value: [message] });
  assert.deepEqual(await app.call('dev1', 'read_messages'), { ok: true, value: [] });
  assert.deepEqual(await app.call('dev2', 'read_messages'), { ok: true, value: [] }, 'not for dev2');
  assert.deepEqual(await app.call('docs', 'send_message', { to: 'parent', subject: 'Done: docs', body: '' }), { ok: true, value: { number: 2 } });
  assert.deepEqual(app.woken.at(-1), ['dev1', wakeLine('0002', 'docs')], 'parent: the session that started it');
  assert.deepEqual(app.errors, []);
});

test('a message to "owner" wakes nobody: it reaches the user as a notification of the sender', async () => {
  const app = createMessagingSquad();
  assert.deepEqual(await send(app, 'dev1', 'owner'), { ok: true, value: { number: 1 } });
  assert.deepEqual(app.woken, []);
  assert.deepEqual(app.notified, [['dev1', { kind: 'message', title: 'Task: parser', body: 'Write the parser.' }]]);
  const story = fs.readFileSync(app.control.squadStory('dev1').file, 'utf8');
  assert.ok(story.includes('0001 · dev1 → owner: Task: parser') && story.includes('Write the parser.'), story);
});

test('a message to "all" wakes the squad but the sender and the sessions without the tools', async () => {
  const app = createMessagingSquad();
  app.member('ended', 'ended', 'lead', null);
  app.noTools.add('dev2');
  assert.deepEqual(await send(app, 'dev1', 'all'), { ok: true, value: { number: 1 } });
  assert.deepEqual(app.woken, [
    ['lead', wakeLine('0001', 'dev1')],
    ['docs', wakeLine('0001', 'dev1')],
  ]);
  for (const reader of ['lead', 'dev2', 'docs']) assert.equal((await app.call(reader, 'read_messages')).value.length, 1, reader);
  assert.deepEqual((await app.call('dev1', 'read_messages')).value, [], 'not its own');
});

test('a name outside the squad, or "parent" for a session nobody started, is refused, and nothing is sent', async () => {
  const app = createMessagingSquad();
  for (const [caller, to] of [
    ['lead', 'stranger'],
    ['lead', 'nobody'],
    ['lead', 'parent'],
    ['stranger', 'lead'],
    ['dev1', 'Lead'],
  ]) {
    assert.deepEqual(await send(app, caller, to), { ok: false, error: NOT_IN_SQUAD }, `${caller} → ${to}`);
  }
  assert.deepEqual([app.woken, app.notified], [[], []]);
  assert.equal(fs.existsSync(path.join(app.squadsDir, 'squad', 'messages')), false);
});

test('a session of any CLI without the tools cannot be sent a message, nor one that is not running', async () => {
  const app = createMessagingSquad();
  app.member('ended', 'ended', 'lead', null);
  for (const id of ['dev1', 'dev2', 'docs']) app.noTools.add(id);
  for (const to of ['dev1', 'dev2', 'docs', 'ended']) assert.deepEqual(await send(app, 'lead', to), { ok: false, error: NO_TOOLS }, to);
  assert.deepEqual(app.woken, []);
  app.noTools.delete('dev2');
  assert.equal((await send(app, 'lead', 'dev2')).ok, true);
  assert.deepEqual(
    (await app.call('dev2', 'read_messages')).value.map((message) => message.number),
    [1],
    'nothing was stored before',
  );
});

test('a session alone becomes the lead of a squad of its own when it first sends a message', async () => {
  const app = createApp();
  assert.deepEqual(await send(app, 'lead', 'dev1'), { ok: false, error: NOT_IN_SQUAD });
  assert.deepEqual(app.saved, [], 'no squad for a message that is not sent');
  assert.deepEqual(await send(app, 'lead', 'owner'), { ok: true, value: { number: 1 } });
  assert.deepEqual(app.saved, [['lead', { launchedBy: null, squadId: 'squad-1', squadName: 'lead' }]]);
  assert.equal(fs.existsSync(path.join(app.squadsDir, 'squad-1', 'messages', '0001-lead-to-owner.md')), true);
  assert.equal((await app.start()).name, 'claude-1', 'its squad is the one its sessions join');
  assert.equal(app.link('new-2').squadId, 'squad-1');
});

test('read_messages of a session in no squad is empty', async () => {
  const app = createApp();
  assert.deepEqual(await app.call('lead', 'read_messages'), { ok: true, value: [] });
  assert.deepEqual(app.saved, []);
});

test("the squad's story: its members as the tools see them, and its messages; none for a session in no squad", async () => {
  const app = createMessagingSquad();
  app.live.get('dev1').busy = true;
  await send(app, 'lead', 'dev1');
  const { file } = app.control.squadStory('docs');
  assert.equal(file, path.join(app.squadsDir, 'squad', 'story.md'));
  const story = fs.readFileSync(file, 'utf8');
  for (const row of ['| lead | claude | App | idle |', '| dev1 | codex | App | working |', '| dev2 | opencode | App | idle |', '| docs | claude | App | idle |']) {
    assert.ok(story.includes(row), `${row}\n${story}`);
  }
  assert.equal(story.includes('stranger'), false);
  assert.ok(story.includes('0001 · lead → dev1: Task: parser'));
  assert.deepEqual(app.control.squadStory('stranger-2'), { error: 'This session is not in a squad.' });
});

test('a new session cannot take a name that messages use: all, owner, parent', async () => {
  const app = createApp();
  for (const name of ['all', 'owner', 'parent']) assert.equal(await app.refused({ name }), `The name "${name}" is already used in this squad.`);
});

// --- Status and claimed files (design 9) ---

test('set_status and claim_files: what each one does, and the files it holds, in list_sessions and in the story', async () => {
  const app = createMessagingSquad();
  app.live.get('dev1').projectPath = '/Users/demo/app';
  app.live.get('dev2').projectPath = '/Users/demo/app/src';
  assert.deepEqual(await app.call('dev1', 'set_status', { issue: 'The parser', next: 'Write the tests' }), { ok: true, value: { issue: 'The parser', next: 'Write the tests', at: '2026-12-02T10:00:00.000Z' } });
  const until = new Date(MESSAGE_AT + 60 * 60_000).toISOString();
  assert.deepEqual(await app.call('dev1', 'claim_files', { paths: ['src/'] }), { ok: true, value: { conflicts: [] } });
  // dev2 runs in src: its relative path is the same file.
  assert.deepEqual(await app.call('dev2', 'claim_files', { paths: ['parse.js'], minutes: 30 }), { ok: true, value: { conflicts: [{ path: '/Users/demo/app/src/', by: 'dev1', until }] } });

  const rows = (await app.call('lead', 'list_sessions')).value;
  const row = (name) => rows.find((one) => one.name === name);
  assert.equal(row('dev1').status.next, 'Write the tests');
  assert.deepEqual(row('dev1').claims, [{ path: '/Users/demo/app/src/', until }]);
  assert.deepEqual(row('dev2').claims, [{ path: '/Users/demo/app/src/parse.js', until: new Date(MESSAGE_AT + 30 * 60_000).toISOString() }]);
  assert.deepEqual([row('lead').status, row('lead').claims], [null, []]);
  assert.equal(
    rows.some((one) => one.name === 'stranger'),
    false,
  );

  const story = fs.readFileSync(path.join(app.squadsDir, 'squad', 'story.md'), 'utf8');
  assert.ok(story.includes('### dev1\n\nIssue: The parser\nNext: Write the tests\n'), story);
  assert.ok(story.includes('| /Users/demo/app/src/ | dev1 |'), story);

  assert.deepEqual(await app.call('dev1', 'release_files'), { ok: true, value: { released: 1 } });
  assert.deepEqual(await app.call('dev2', 'release_files', { paths: ['/Users/demo/app/src/parse.js', 'other.js'] }), { ok: true, value: { released: 1 } });
  assert.deepEqual(
    (await app.call('lead', 'list_sessions')).value.flatMap((one) => one.claims),
    [],
  );
  assert.deepEqual(app.errors, []);
});

test('a session alone that sets its status or claims files is the lead of a squad of its own', async () => {
  const app = createApp();
  assert.equal((await app.call('lead', 'claim_files', { paths: ['README.md'] })).ok, true);
  assert.deepEqual(app.saved, [['lead', { launchedBy: null, squadId: 'squad-1', squadName: 'lead' }]]);
  const [row] = (await app.call('lead', 'list_sessions')).value;
  assert.deepEqual(
    row.claims.map((claim) => claim.path),
    ['/Users/demo/app/README.md'],
  );
});

// --- Any call ---

test('tools() are the tools of session-control-tools.js, and each one can be called', async () => {
  const app = createSquad();
  assert.equal(app.control.tools(), TOOLS);
  const args = {
    start_session: { prompt: 'Do the work' },
    read_session: { sessionId: 'child' },
    wait_for_sessions: { sessionIds: ['child'] },
    stop_session: { sessionId: 'child' },
    send_message: { to: 'sibling', subject: 'Task: parser', body: 'Write it.' },
    claim_files: { paths: ['src/'] },
  };
  args.show_ui = { title: 'Pick', ui: 'root = Stack([t])\nt = TextContent("Hi")' };
  args.notify_user = { title: 'Tests pass' };
  args.send_to_devices = { to: ['Phone'], text: 'Look' };
  args.schedule_task = { name: 'Later', prompt: 'Do the work', at: new Date(Date.now() + 7 * 86400000).toISOString() };
  args.update_plan = { changes: [{ op: 'add_todo', text: 'Later' }] };
  args.search_sessions = { query: 'parser' };
  args.search_actions = {};
  args.read_activity = {};
  args.read_action = { id: 1 };
  args.update_sessions = { changes: [{ sessionId: 'child', op: 'star' }] };
  args.update_project = { op: 'set', name: 'Renamed' };
  args.open_in_axiboard = { op: 'project_tab', tab: 'plan' };
  // Those that ask the user first are called with their answers in manage-*.test.js.
  for (const { name } of TOOLS.filter((t) => !['add_project_folder', 'detach_project_folder', 'read_tasks', 'run_task', 'update_schedules'].includes(t.name))) assert.equal((await app.call('lead', name, args[name])).ok, true, name);
});

test('an unknown tool and wrong arguments are refused', async () => {
  const app = createApp();
  for (const name of ['delete_session', 'constructor', '__proto__', '', undefined]) {
    assert.deepEqual(await app.call('lead', name, {}), { ok: false, error: `Unknown tool: ${name}.` });
  }
  assert.deepEqual(await app.call('lead', 'read_session', { sessionId: 1 }), { ok: false, error: '"sessionId" must be text.' });
  assert.deepEqual(await app.call('lead', 'list_projects', 'all'), { ok: false, error: 'The arguments must be an object.' });
  assert.deepEqual(app.errors, []);
});

test('a call never throws: an unexpected error is logged, and what failed is not told', async () => {
  const app = createSquad();
  app.tail = async () => {
    throw new Error('/Users/demo/secret cannot be read');
  };
  assert.deepEqual(await app.call('lead', 'read_session', { sessionId: 'child' }), { ok: false, error: FAILED });
  assert.match(String(app.errors[0].at(-1)), /cannot be read/);
  assert.deepEqual(await app.call('lead', { toString: 1 }, {}), { ok: false, error: FAILED });
  assert.equal((await app.call('lead', 'list_projects', {}, null)).ok, true);
  assert.equal((await app.call('lead', 'list_projects')).ok, true);
});

/** A data folder of its own for the records show_ui keeps, until `done()`. */
function genUiFolder() {
  const before = process.env.AXIBOARD_DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'show-ui-'));
  process.env.AXIBOARD_DATA_DIR = dataDir;
  return {
    dataDir,
    done() {
      if (before === undefined) delete process.env.AXIBOARD_DATA_DIR;
      else process.env.AXIBOARD_DATA_DIR = before;
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

const VALID_UI = 'root = Stack([title, ask])\ntitle = TextContent("Which one?", "large-heavy")\nask = Buttons([Button("A", @ToAssistant("Use A")), Button("B", @ToAssistant("Use B"))])';

test('ui_reference gives the guide as text', async () => {
  const app = createApp();
  const guide = await app.call('lead', 'ui_reference', {});
  assert.deepEqual(guide, { ok: true, text: uiGuide() });
  assert.deepEqual(app.shown, []);
});

test('show_ui keeps what it shows and answers with the link on the first line', async () => {
  const folder = genUiFolder();
  try {
    const app = createApp({ genUi: genUiStore });
    const result = await app.call('lead', 'show_ui', { title: 'Pick one', ui: VALID_UI });
    assert.equal(result.ok, true, result.error);
    const [first, second, ...rest] = result.text.split('\n');
    const id = first.match(/^Shown to the user in Axiboard: axiboard-ui:\/\/([A-Za-z0-9]{10}) \(Pick one\)$/)?.[1];
    assert.ok(id, first);
    assert.equal(second, 'What the user does in it reaches you as a new message.');
    assert.deepEqual(rest, []);
    const record = genUiStore.get(id);
    assert.deepEqual({ ...record, createdAt: typeof record.createdAt }, { id, sessionId: 'lead', projectId: 'p1', title: 'Pick one', source: VALID_UI, createdAt: 'number' });
    assert.deepEqual(app.errors, []);
  } finally {
    folder.done();
  }
});

test('show_ui keeps the title on one line, and the session by the id it has', async () => {
  const folder = genUiFolder();
  try {
    const app = createApp({ genUi: genUiStore });
    app.open('loose', { projectPath: '/Users/demo/other' });
    const result = await app.call('loose', 'show_ui', { title: '  Two\n  lines\t here ', ui: VALID_UI });
    assert.equal(result.ok, true, result.error);
    assert.match(result.text.split('\n')[0], /^Shown to the user in Axiboard: axiboard-ui:\/\/[A-Za-z0-9]{10} \(Two lines here\)$/);
    const id = result.text.match(/axiboard-ui:\/\/([A-Za-z0-9]{10})/)[1];
    assert.deepEqual([genUiStore.get(id).title, genUiStore.get(id).projectId], ['Two lines here', 'p2']);
    assert.deepEqual(await app.call('lead', 'show_ui', { title: ' \n ', ui: VALID_UI }), { ok: false, error: '"title" must not be blank.' });
  } finally {
    folder.done();
  }
});

test('show_ui with a source that has errors keeps nothing and lists each one for the agent', async () => {
  const folder = genUiFolder();
  try {
    const app = createApp({ genUi: genUiStore });
    const result = await app.call('lead', 'show_ui', { title: 'Broken', ui: 'root = Stack([a, b])\na = Gauge(1)\nb = TextContent(5)' });
    assert.equal(result.ok, false);
    assert.match(result.error, /^The interface was not shown: 2 things are wrong with the source\. Fix them and call show_ui again\.\n- Unknown component "Gauge"/);
    assert.match(result.error, /\n- field "\/text" expects string but got number \(in "b"\)$/);
    assert.equal(fs.existsSync(path.join(folder.dataDir, 'genui')), false, 'nothing is kept');
    const one = await app.call('lead', 'show_ui', { title: 'Broken', ui: 'root = Stack([b])\nb = Button("Go", @OpenUrl("javascript:alert(1)"))' });
    assert.deepEqual(one, { ok: false, error: 'The interface was not shown: one thing is wrong with the source. Fix it and call show_ui again.\n- @OpenUrl takes an http or https address, not "javascript:alert(1)".' });
  } finally {
    folder.done();
  }
});

test('show_ui checks its arguments against the schema', async () => {
  const app = createApp();
  const empty = await app.call('lead', 'show_ui', { title: '', ui: VALID_UI });
  assert.deepEqual(empty, { ok: false, error: '"title" must be text of 1 to 120 characters.' });
  assert.deepEqual(await app.call('lead', 'show_ui', { title: 'x'.repeat(121), ui: VALID_UI }), { ok: false, error: '"title" must be text of 1 to 120 characters.' });
  assert.deepEqual(await app.call('lead', 'show_ui', { title: 'T' }), { ok: false, error: '"ui" must be text of 1 to 100000 characters.' });
  assert.deepEqual(await app.call('lead', 'show_ui', { title: 'T', ui: 'x'.repeat(100001) }), { ok: false, error: '"ui" must be text of 1 to 100000 characters.' });
});

// --- The project's plan ---

test("read_plan and update_plan work on the caller's project, or the one it names", async () => {
  const app = createApp();
  const value = async (tool, args = {}, caller = 'lead') => {
    const result = await app.call(caller, tool, args);
    assert.equal(result.ok, true, result.error);
    return result.value;
  };
  assert.deepEqual(await value('read_plan'), { project: { id: 'p1', name: 'App' }, phases: [], openTodos: 0, archived: { phases: 0, todos: 0 } });

  const update = await value('update_plan', {
    changes: [
      { op: 'add_phase', text: 'Phase 1: Build', ref: 'a' },
      { op: 'add_item', phase: 'a', text: 'Tables', done: true, after: null },
      { op: 'add_item', phase: 'a', text: 'Store', after: '' },
      { op: 'add_todo', text: 'Ask about the icon' },
    ],
  });
  assert.deepEqual(update, { changed: true, added: ['entry-1', 'entry-2', 'entry-3', 'entry-4'], refs: { a: 'entry-1' } });
  let plan = await value('read_plan', { phases: ['entry-1'], todos: true });
  assert.deepEqual(
    plan.phases,
    [
      {
        id: 'entry-1',
        title: 'Phase 1: Build',
        done: false,
        items: [
          { id: 'entry-3', text: 'Store', done: false },
          { id: 'entry-2', text: 'Tables', done: true },
        ],
      },
    ],
    '"after": "" is the first place',
  );
  assert.deepEqual(plan.todos, [{ id: 'entry-4', text: 'Ask about the icon' }]);
  // The tick is the caller's.
  await value('update_plan', { changes: [{ op: 'set_done', id: 'entry-3', done: true }] });
  assert.deepEqual(
    app.planDb.planRows.links.map((link) => [link.itemText, link.sessionId, link.entryId]),
    [
      ['Tables', 'lead', 'entry-2'],
      ['Store', 'lead', 'entry-3'],
    ],
  );

  // Another project, by name or id.
  await value('update_plan', { project: 'other', changes: [{ op: 'add_todo', text: 'Elsewhere' }] });
  assert.deepEqual(
    (await value('read_plan', { project: 'p2', todos: true })).todos.map((todo) => todo.text),
    ['Elsewhere'],
  );
  assert.deepEqual(
    (await value('read_plan', { todos: true })).todos.map((todo) => todo.text),
    ['Ask about the icon'],
  );
});

test('the plan tools refuse what they cannot do, in a sentence', async () => {
  const app = createApp();
  const refused = async (tool, args, caller = 'lead') => {
    const result = await app.call(caller, tool, args);
    assert.equal(result.ok, false);
    return result.error;
  };
  // The plan has no text: there is no tool to edit one.
  assert.match(await refused('edit_plan', { append: 'x' }), /./);
  assert.match(await refused('update_plan', { changes: [{ op: 'set_done', id: 'nope', done: true }] }), /no nope in this plan/);
  assert.match(await refused('read_plan', { project: 'Nowhere' }), /No project named "Nowhere"/);
  app.open('loose', { projectPath: '/Users/demo/elsewhere' });
  assert.match(await refused('read_plan', {}, 'loose'), /not in a project/);
  assert.deepEqual(app.errors, []);
});
