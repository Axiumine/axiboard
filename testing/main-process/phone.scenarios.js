// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What a paired phone may ask of the desktop, as main.ts wires it: the methods
// only main knows (terminals, notices, files, plans), each handed to the module
// that does the work with its arguments in order. Run by test/main-process-phone.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */
/** @typedef {import('../../src/main/remote-api').LocalMethod} LocalMethod */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
const fresh = (/** @type {Record<string, unknown>} */ extra = {}) => h.bootMain({ before: () => db().setSetting('global', {}), stubs: extra });
/** @returns {methods is Record<string, LocalMethod>} @param {Record<string, LocalMethod | undefined>} methods */
const allThere = (methods) => Object.values(methods).every((method) => method !== undefined);
const methodsOf = (/** @type {Ctx} */ ctx) => {
  const methods = h.need(ctx.first('createRemoteApi').args[0].localMethods, 'the local methods');
  if (!allThere(methods)) throw new Error('a local method is missing');
  return methods;
};
/** @returns {Map<string, import('./types').FakeSession>} */
const sessionsOf = (/** @type {Ctx} */ ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const tmpDir = (/** @type {string} */ name) => h.tmp(name);
const client = { id: 'phone-1', device: { id: 'phone-1', name: 'Phone' } };

/** Replaces the methods of `target` with ones that note their arguments and answer with a marker. */
function recorder(/** @type {object} */ target, /** @type {string[]} */ names) {
  /** @type {unknown[][]} */
  const calls = [];
  for (const name of names)
    Reflect.set(target, name, (/** @type {unknown[]} */ ...args) => {
      calls.push([name, ...args]);
      return { marker: name };
    });
  return calls;
}

test('a phone attaches to a live session terminal, fits it to its screen and gives it back', async () => {
  const ctx = await fresh();
  const methods = methodsOf(ctx);
  const fanout = ctx.first('createTerminalFanout').result;
  const calls = recorder(fanout, ['attach', 'detach', 'detachClient', 'resized']);
  /** @type {number[][]} */
  const resized = [];
  /** @type {import('./types').FakeSession} */
  const session = { exited: false, desktopSize: { cols: 90, rows: 20 }, pty: { cols: 70, rows: 25, resize: (...size) => resized.push(size) } };
  sessionsOf(ctx).set('live', session);
  assert.throws(() => methods['attach-terminal'](client, 'none', 4), /This session is not running/);
  assert.deepEqual(methods['attach-terminal'](client, 'live', 4), { marker: 'attach' });
  methods['attach-terminal'](client, 'live');
  assert.deepEqual(
    calls.filter(([name]) => name === 'attach').map((call) => call.slice(2)),
    [
      ['live', client, 4],
      ['live', client, null],
    ],
  );
  assert.throws(() => methods['fit-terminal'](client, 'none', 50, 20), /not running/);
  assert.deepEqual(methods['fit-terminal'](client, 'live', 50, 20), { cols: 50, rows: 20 });
  assert.equal(session.remoteFit, client);
  assert.deepEqual(resized, [[50, 20]]);
  assert.deepEqual(methods['unfit-terminal']({ id: 'other' }, 'live'), { cols: 70, rows: 25 });
  assert.deepEqual(methods['unfit-terminal'](client, 'live'), { cols: 90, rows: 20 });
  assert.deepEqual(resized.at(-1), [90, 20]);
  assert.equal(session.remoteFit, null);
  assert.equal(methods['unfit-terminal'](client, 'none'), null);
  // Axiboard Server's interface, in this process, sizes the program as the desktop's window does: a phone gives that size back.
  const own = { id: 'terminal', device: { id: 'desktop', name: 'Server' } };
  methods['fit-terminal'](own, 'live', 136, 46);
  methods['fit-terminal'](client, 'live', 50, 20);
  assert.deepEqual(methods['unfit-terminal'](client, 'live'), { cols: 136, rows: 46 });
  // A card of it is a look in passing: the program gets back what it had before.
  methods['fit-terminal'](own, 'live', 52, 17, true);
  assert.deepEqual(methods['unfit-terminal'](own, 'live'), { cols: 136, rows: 46 });
  assert.deepEqual(resized.at(-1), [136, 46]);
  sessionsOf(ctx).set('nopty', { exited: false });
  assert.equal(methods['unfit-terminal'](client, 'nopty'), null);
  session.remoteFit = client;
  assert.equal(methods['detach-terminal'](client, 'live'), true);
  assert.equal(session.remoteFit, null);
  assert.deepEqual(
    calls.filter(([name]) => name === 'detach'),
    [['detach', session, client]],
  );
  assert.equal(methods['detach-terminal'](client, 'none'), true);
  sessionsOf(ctx).clear();
});

test('a closed phone connection leaves the notices, the fanout and every fitted terminal', async () => {
  const ctx = await fresh();
  const calls = recorder(ctx.first('createTerminalFanout').result, ['detachClient', 'resized']);
  /** @type {unknown[]} */
  const left = [];
  Object.assign(ctx.first('createSessionNotices').result, {
    clientClosed: (/** @type {unknown} */ who) => {
      left.push(who);
    },
  });
  const fitted = { exited: false, remoteFit: client, pty: { resize() {} } };
  const other = { exited: false, remoteFit: { id: 'x' }, pty: { resize() {} } };
  sessionsOf(ctx).set('a', fitted);
  sessionsOf(ctx).set('b', fitted);
  sessionsOf(ctx).set('c', other);
  /** @type {{ onClientClosed(client: object): void }} */
  const remote = h.having(h.need(ctx.fakes.remote.options), 'onClientClosed');
  remote.onClientClosed(client);
  assert.deepEqual(left, [client]);
  assert.deepEqual(
    calls.filter(([name]) => name === 'detachClient'),
    [['detachClient', client]],
  );
  assert.equal(fitted.remoteFit, null);
  assert.notEqual(other.remoteFit, null);
  sessionsOf(ctx).clear();
});

test('the notices and the alerts a phone reads and marks go to the session notices', async () => {
  const ctx = await fresh();
  const methods = methodsOf(ctx);
  const notices = ctx.first('createSessionNotices').result;
  const alerts = ctx.first('createSessionAlerts').result;
  /** @type {unknown[][]} */
  const seen = [];
  Object.assign(notices, {
    snapshot: () => ({ snapshot: true }),
    setRead: (/** @type {string} */ id, /** @type {boolean} */ value) => {
      seen.push(['setRead', id, value]);
      return 'read-answer';
    },
    setViewing: (/** @type {unknown} */ who, /** @type {string | null} */ id) => {
      seen.push(['setViewing', who, id]);
      return 'viewing-answer';
    },
  });
  Object.assign(alerts, {
    opened: (/** @type {string} */ id) => {
      seen.push(['alertOpened', id]);
    },
    snapshot: () => ({ alerts: true }),
  });
  assert.deepEqual(methods['get-session-notices'](), { snapshot: true });
  assert.equal(methods['mark-read'](client, 's1'), 'read-answer');
  assert.equal(methods['mark-unread'](client, 's2'), 'read-answer');
  assert.equal(methods['set-viewing'](client, 's3'), 'viewing-answer');
  assert.equal(methods['set-viewing'](client, undefined), 'viewing-answer');
  assert.deepEqual(methods['get-session-alerts'](), { alerts: true });
  assert.deepEqual(seen, [
    ['alertOpened', 's1'],
    ['setRead', 's1', true],
    ['setRead', 's2', false],
    ['alertOpened', 's3'],
    ['setViewing', client, 's3'],
    ['setViewing', client, null],
  ]);
  ctx.fakes.bridge.diffs = [{ id: 'd1' }];
  assert.deepEqual(methods['list-pending-diffs'](), [{ id: 'd1' }]);
  assert.deepEqual(methods['mcp-diff-response'](client, 's1', 'd1', 'accept'), { ok: true });
  assert.deepEqual(methods['mcp-diff-accept-edited'](client, 's1', 'd2', 'the text as edited'), { ok: true });
  assert.deepEqual(
    ctx.fakes.bridge.calls.find(([name]) => name === 'resolvePendingDiff'),
    ['resolvePendingDiff', 's1', 'd1', 'accept', null],
  );
});

test('a phone runs a schedule, lists and makes folders, and edits the plan through main', async () => {
  const ctx = await fresh({ 'projects.changePlanLine': (/** @type {unknown[]} */ ...args) => ({ planLine: args }), 'projects.addProjectFileBytes': (/** @type {unknown[]} */ ...args) => ({ added: args }) });
  const methods = methodsOf(ctx);
  Object.assign(ctx.first('createSessionLauncher').result, { runSchedule: (/** @type {string} */ id, /** @type {object} */ trusted) => ({ ran: id, trusted }) });
  assert.deepEqual(methods['run-schedule'](client, 'sched-1'), { ran: 'sched-1', trusted: { unseen: true } });
  // Run now at Axiboard Server's interface is a person's start: its session is attended like any other of theirs.
  assert.deepEqual(methods['run-schedule']({ device: { id: 'desktop' } }, 'sched-1'), { ran: 'sched-1', trusted: { origin: 'terminal' } });
  const base = tmpDir('folders');
  fs.mkdirSync(path.join(base, 'visible'));
  fs.mkdirSync(path.join(base, '.hidden'));
  const listed = await methods['list-folders'](client, base, false);
  const hidden = await methods['list-folders'](client, base, true);
  assert.ok(JSON.stringify(listed).includes('visible'));
  assert.ok(!JSON.stringify(listed).includes('.hidden'));
  assert.ok(JSON.stringify(hidden).includes('.hidden'));
  assert.ok(await methods['list-folders'](client, undefined, undefined));
  const made = await methods['create-folder'](client, base, 'brand-new');
  assert.equal(fs.existsSync(path.join(base, 'brand-new')), true);
  assert.ok(made);
  assert.deepEqual(methods['set-plan-item'](client, 'p1', 'todos', 3, 1, 'old text'), { planLine: ['p1', { kind: 'todos', lineNo: 3, expected: 'old text' }, { done: true }] });
  assert.deepEqual(methods['edit-plan-item'](client, 'p1', 'todos', 4, 'new text', 'old'), { planLine: ['p1', { kind: 'todos', lineNo: 4, expected: 'old' }, { text: 'new text' }] });
  const added = h.list(h.record(methods['add-project-file-bytes'](client, 'p1', 'a.bin', Buffer.from('hi').toString('base64'))).added);
  assert.equal(added[0], 'p1');
  assert.equal(String(added[2]), 'hi');
});

test('the file methods of a phone reach the phone files with their arguments in order', async () => {
  const ctx = await fresh({ 'projects.phoneEnvFilePath': (/** @type {string} */ project, /** @type {string} */ file) => `${file}@env` });
  const methods = methodsOf(ctx);
  const files = ctx.first('createPhoneFiles').result;
  const calls = recorder(files, ['list', 'read', 'chunk', 'save', 'locate', 'manage', 'trashMany', 'upload', 'create', 'duplicate', 'paste', 'timeline', 'timelineDiff', 'search', 'replace']);
  const piece = { name: 'piece' };
  const options = { query: 'x' };
  /** @type {[string, unknown[], string, unknown[]][]} */
  const table = [
    ['list-project-directory', ['/r', 'sub'], 'list', ['/r', 'sub']],
    ['read-project-file', ['/r', 'a.txt'], 'read', ['/r', 'a.txt@env']],
    ['read-project-file-chunk', ['/r', 'a.txt', 9], 'chunk', ['/r', 'a.txt', 9]],
    ['save-project-file', ['/r', 'a.txt', 'body', 'v1'], 'save', ['/r', 'a.txt@env', 'body', 'v1']],
    ['locate-file', ['src/a.ts', '/cwd'], 'locate', ['src/a.ts', '/cwd']],
    ['manage-project-entry', ['/r', 'a', 'rename', 'b'], 'manage', ['/r', 'a', 'rename', 'b']],
    ['trash-project-entries', ['/r', ['a', 'b']], 'trashMany', ['/r', ['a', 'b']]],
    ['upload-project-file-chunk', ['/r', 'dir', 'f.bin', piece], 'upload', ['/r', 'dir', 'f.bin', piece]],
    ['create-project-entry', ['/r', 'dir', 'n', 'file'], 'create', ['/r', 'dir', 'n', 'file']],
    ['duplicate-project-entry', ['/r', 'a'], 'duplicate', ['/r', 'a']],
    ['paste-project-entry', ['/s', 'a', '/t', 'b', 'copy'], 'paste', ['/s', 'a', '/t', 'b', 'copy']],
    ['get-file-timeline', ['/r', 'a'], 'timeline', ['/r', 'a']],
    ['get-file-timeline-diff', ['/r', 'a', 'h1', '/repo', 'old'], 'timelineDiff', ['/r', 'a', 'h1', '/repo', 'old']],
    ['search-project-files', ['/r', options], 'search', ['/r', options, client]],
    ['replace-in-project-files', ['/r', options], 'replace', ['/r', options]],
  ];
  for (const [method, args, target, expected] of table) {
    calls.length = 0;
    assert.deepEqual(await methods[method](client, ...args), { marker: target }, method);
    assert.deepEqual(calls, [[target, ...expected]], method);
  }
});

test('the unsaved text of a file goes with it when a device renames or moves it, and stays when it is trashed or copied', async () => {
  const ctx = await fresh();
  // A folder whose files a device reads and saves, with no project to make.
  const root = path.join(os.homedir(), '.claude', 'plans');
  fs.mkdirSync(root, { recursive: true });
  const methods = methodsOf(ctx);
  const files = ctx.first('createPhoneFiles').result;
  const at = (/** @type {string} */ relativePath) => ({ root, relativePath });
  const textOf = async (/** @type {string} */ name) => h.record(h.record(await methods['get-file-draft'](client, at(name))).draft ?? {}).content;
  await methods['save-file-draft'](client, at('a.md'), { content: 'typed', base: '' });
  const done = (/** @type {string} */ action, /** @type {string} */ from, /** @type {string} */ to) => async () => ({ ok: true, action, filePath: path.join(root, from), newFilePath: path.join(root, to) });
  Object.assign(files, { manage: done('rename', 'a.md', 'b.md'), paste: done('move', 'b.md', 'c.md') });
  await methods['manage-project-entry'](client, root, 'a.md', 'rename', 'b.md');
  assert.equal(await textOf('b.md'), 'typed');
  await methods['paste-project-entry'](client, root, 'b.md', root, '', 'move');
  assert.equal(await textOf('b.md'), undefined);
  assert.equal(await textOf('c.md'), 'typed');
  Object.assign(files, { manage: done('trash', 'c.md', ''), paste: done('copy', 'c.md', 'd.md') });
  await methods['manage-project-entry'](client, root, 'c.md', 'trash');
  await methods['paste-project-entry'](client, root, 'c.md', root, '', 'copy');
  assert.equal(await textOf('c.md'), 'typed');
  // A file that a rename in the code moves takes its unsaved text along too.
  h.having(ctx.first('createCodeMethods').args[0], 'onMoved').onMoved({ from: path.join(root, 'c.md'), to: path.join(root, 'e.md') });
  assert.equal(await textOf('e.md'), 'typed');
});

test('a plan file path the phone knows from before the accounts is looked for in every account', async () => {
  const ctx = await fresh();
  const methods = methodsOf(ctx);
  const calls = recorder(ctx.first('createPhoneFiles').result, ['locate']);
  const plansDir = path.join(os.homedir(), '.claude', 'plans');
  fs.mkdirSync(plansDir, { recursive: true });
  fs.writeFileSync(path.join(plansDir, 'found.md'), '# plan');
  methods['locate-file'](client, '~/.claude/plans/found.md', '/cwd');
  methods['locate-file'](client, '~/.claude/plans/absent.md', '/cwd');
  methods['locate-file'](client, '/plain/path.md', '/cwd');
  assert.deepEqual(
    calls.map((call) => call[1]),
    [path.join(plansDir, 'found.md'), '~/.claude/plans/absent.md', '/plain/path.md'],
  );
  const roots = h.having(ctx.first('createPhoneFiles').args[0], 'readRoots', 'roots');
  assert.deepEqual(roots.readRoots(), [plansDir]);
  assert.equal(roots.uploadsDir, path.join(db().DATA_DIR, 'uploads'));
  assert.ok(Array.isArray(roots.roots()));
});

test('the Files tab of a phone lists, pins, reads and saves only the files it already shows', async () => {
  const ctx = await fresh();
  const methods = methodsOf(ctx);
  const dir = tmpDir('listed');
  const opened = path.join(dir, 'opened.md');
  const other = path.join(dir, 'other.md');
  fs.writeFileSync(opened, 'text');
  fs.writeFileSync(other, 'text');
  const app = ctx.first('register', 'ipc/app').args[1];
  void app.saveOpenedFilesState({ opened: [{ filePath: opened, openedAt: new Date().toISOString() }], pinned: [], pinnedProjects: [] });
  const memories = h.record(await methods['get-memories']());
  assert.ok('global' in memories || 'projects' in memories);
  const listedOptions = h.having(ctx.first('createListedFiles').args[0], 'pinnable');
  assert.ok(listedOptions.listed().includes(opened));
  assert.ok(listedOptions.pinnable().includes(opened));
  assert.deepEqual(await methods['set-file-pinned'](client, other, true), { error: 'Only a file of the Files tab can be pinned' });
  await methods['set-file-pinned'](client, opened, true);
  assert.deepEqual(app.readOpenedFilesState().pinned, [opened]);
  await methods['set-file-pinned'](client, opened, false);
  assert.deepEqual(app.readOpenedFilesState().pinned, []);
  const described = h.record(await methods['get-opened-files']());
  assert.deepEqual(
    h.list(described.opened).map((entry) => h.record(entry).filePath),
    [opened],
  );
  const listed = ctx.first('createListedFiles').result;
  const calls = recorder(listed, ['read', 'save']);
  assert.deepEqual(methods['read-listed-file'](client, opened), { marker: 'read' });
  assert.deepEqual(methods['save-listed-file'](client, opened, 'new', 'v2'), { marker: 'save' });
  assert.deepEqual(calls, [
    ['read', opened],
    ['save', opened, 'new', 'v2'],
  ]);
  await methods['remove-opened-file'](client, opened);
  assert.deepEqual(app.readOpenedFilesState().opened, []);
  const added = h.record(await methods['add-opened-file'](client, other));
  assert.equal(added.added, fs.realpathSync(other));
  assert.deepEqual(Object.keys(added).sort(), ['added', 'opened', 'pinned', 'pinnedProjects']);
  assert.deepEqual(
    app.readOpenedFilesState().opened.map((/** @type {{ filePath: string }} */ entry) => entry.filePath),
    [fs.realpathSync(other)],
  );
  assert.deepEqual(await methods['add-opened-file'](client, dir), { error: 'Folders cannot be opened' });
});

test('an attachment from a phone is saved for its session, and the tasks of a phone are its own methods', async () => {
  const ctx = await fresh();
  const methods = methodsOf(ctx);
  const attachments = ctx.first('createAttachments').result;
  /** @type {unknown[][]} */
  const saved = [];
  Object.assign(attachments, {
    save: (/** @type {unknown[]} */ ...args) => {
      saved.push(args);
      return { saved: true };
    },
  });
  assert.deepEqual(methods['save-session-attachment'](client, 'sess', 'pic.png', Buffer.from('png').toString('base64')), { saved: true });
  assert.equal(saved[0][0], 'sess');
  assert.equal(String(saved[0][2]), 'png');
  assert.equal(ctx.first('createAttachments').args[0].dir, path.join(db().DATA_DIR, 'attachments'));
  /** @type {Record<string, unknown>} */
  const taskMethods = ctx.first('createRemoteTasks').result.methods;
  assert.ok(Object.keys(taskMethods).length > 0);
  for (const name of Object.keys(taskMethods)) assert.equal(methods[name], taskMethods[name]);
  const { isSessionFolder } = ctx.first('createRemoteTasks').args[0];
  assert.equal(isSessionFolder('/seen/live'), false);
  sessionsOf(ctx).set('live', { exited: false, projectPath: '/seen/live' });
  assert.equal(isSessionFolder('/seen/live'), true);
  db().upsertCachedSessions([{ sessionId: 'old', folder: 'f', projectPath: '/seen/before', modified: new Date().toISOString() }]);
  assert.equal(isSessionFolder('/seen/before'), true);
});

test('the changes of a phone to the pins, the projects and a plan move reach the handlers of the window, arguments in order', async () => {
  const ctx = await fresh();
  const methods = methodsOf(ctx);
  /** @type {unknown[][]} */
  const asked = [];
  const answers = new Map([['retry-plan-migration', { error: 'Not yet' }]]);
  for (const channel of ['move-pinned-file', 'set-files-project-pinned', 'move-pinned-files-project', 'remove-project', 'retry-plan-migration', 'add-opened-files']) {
    ctx.handler(channel).fn = (/** @type {unknown} */ _event, /** @type {unknown[]} */ ...args) => {
      asked.push([channel, ...args]);
      return answers.get(channel) ?? { channel, added: [], rejected: [] };
    };
  }
  assert.equal(h.record(await methods['move-pinned-file'](client, '/a/b.md', 1)).channel, 'move-pinned-file');
  await methods['set-files-project-pinned'](client, 'group', true);
  await methods['move-pinned-files-project'](client, 'group', 2);
  assert.deepEqual(await methods['remove-project'](client, '/code/shop'), { ok: true });
  assert.deepEqual(await methods['retry-plan-migration'](client, 'p1'), { error: 'Not yet' });
  // A file the window neither took nor said why not.
  assert.deepEqual(await methods['add-opened-file'](client, '/a/c.md'), { error: 'Not added' });
  assert.deepEqual(asked, [
    ['move-pinned-file', '/a/b.md', 1],
    ['set-files-project-pinned', 'group', true],
    ['move-pinned-files-project', 'group', 2],
    ['remove-project', '/code/shop'],
    ['retry-plan-migration', 'p1'],
    ['add-opened-files', ['/a/c.md']],
  ]);
});

test('a phone follows a file of the Files tab, and is told of the draft the computer keeps of one by its id', async () => {
  const ctx = await fresh();
  const methods = methodsOf(ctx);
  const opened = path.join(tmpDir('followed'), 'opened.md');
  fs.writeFileSync(opened, 'text');
  void ctx.first('register', 'ipc/app').args[1].saveOpenedFilesState({ opened: [{ filePath: opened, openedAt: new Date().toISOString() }], pinned: [], pinnedProjects: [] });
  /** @type {typeof import('../../src/main/remote-drafts')} */
  const remoteDrafts = require(h.src('remote-drafts.ts'));
  const id = remoteDrafts.draftId(opened);
  assert.deepEqual(await methods['watch-open-file'](client, { listed: opened }), { ok: true, id });
  assert.equal(await methods['unwatch-open-file'](client, id), true);
  assert.equal(h.record(await methods['watch-open-file'](client, { listed: `${opened}.other` })).ok, false);
  /** @type {unknown[][]} */
  const heard = [];
  h.real('broadcast').addSink((/** @type {string} */ channel, /** @type {unknown[]} */ args) => {
    if (channel === 'file-draft-changed') heard.push(args);
  });
  ctx.handler('draft-set').fn({ sender: null }, opened, { content: 'typed', base: 'text' });
  assert.deepEqual(heard, [[id, 'dirty']]);
});
