// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local.sh of a project's folders and the sessions that run with what it was before (src/main/overview/restart.ts,
// readers/preload.ts), and what the project's Settings show (readers/settings.ts). A local.sh can hold secrets: no test
// here, and nothing they test, opens one.
const { after, afterEach, mock, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { commit, git, ownGitConfig, worktree } = require('../testing/merge-queue-repo');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { envReader, restartReader } = main('overview/readers/preload');
const { foldersReader, lspReader, setupReader, spaceReader } = main('overview/readers/settings');
const { changedAtOf } = main('overview/restart');

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-ov-settings-')));
const config = ownGitConfig();
after(() => {
  for (const dir of [base, config]) fs.rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

/** When the sessions of the tests started, and a time before and after it, in seconds. */
const STARTED = 1_800_000_000;
const [BEFORE, AFTER] = [STARTED - 60, STARTED + 60];

/** A folder; `changedAt` is when its local.sh was written, in seconds. */
function folder(name, changedAt) {
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  if (changedAt) {
    fs.writeFileSync(path.join(dir, 'local.sh'), 'A=1\n');
    fs.utimesSync(path.join(dir, 'local.sh'), changedAt, changedAt);
  }
  return dir;
}
function repository(name) {
  const root = folder(name);
  git(root, 'init', '--quiet');
  commit(root, { 'a.txt': 'a' });
  return { base, root };
}
const session = (id, projectPath, about = {}) => ({ id, session: { projectPath, runtime: 'claude', _openedAt: STARTED * 1000, ...about } });
const attached = (dir, mode = 'inplace') => ({ path: dir, mode, branch: null });

async function restartOf(root, folders, open) {
  const reader = restartReader({ sessions: { openIn: () => open, titleOf: (id) => `Title of ${id}` }, foldersOf: () => folders });
  return (await reader.read({ id: 'p1', root, folders: folders.map((one) => one.path) }, {})).value;
}
const staleIds = async (...args) => (await restartOf(...args)).sessions.map(({ sessionId }) => sessionId);

test('a session that waits for others counts as busy: a restart would end what it waits with', async () => {
  const root = folder('waits', AFTER);
  const open = [session('waiter', root, { _awaiting: { since: 1, until: 2, for: [] } }), session('done', root)];
  assert.deepEqual(
    (await restartOf(root, [], open)).sessions.map(({ sessionId, busy }) => [sessionId, busy]),
    [
      ['waiter', true],
      ['done', false],
    ],
  );
});

test('a session is to be restarted when a local.sh that it loaded changed after it started', async () => {
  const [root, api, web, away] = [folder('own', BEFORE), folder('api', AFTER), folder('web', BEFORE), folder('away')];
  const folders = [attached(api), attached(web)];
  const open = [session('late', `${api}/src`, { _openedAt: STARTED * 1000 + 1, _cliBusy: true }), session('web', web), session('api', api, { _subagentsBusy: true }), session('own', root), session('away', away)];
  assert.deepEqual(await restartOf(root, folders, open), {
    sessions: [
      { sessionId: 'api', title: 'Title of api', startedAt: STARTED * 1000, busy: true, folder: 'api' },
      { sessionId: 'late', title: 'Title of late', startedAt: STARTED * 1000 + 1, busy: true, folder: 'api' },
    ],
    openCode: 0,
    unread: [],
  });
  folder('own', AFTER);
  const all = await restartOf(root, folders, open);
  assert.deepEqual(
    all.sessions.map((one) => [one.sessionId, one.folder]),
    [
      ['web', 'web'],
      ['api', 'api'],
      ['own', 'own'],
      ['away', 'away'],
      ['late', 'api'],
    ],
    "the project's own is loaded everywhere",
  );
});

test("one that has ended, a plain terminal and one that never started are not to be restarted; OpenCode's are only counted", async () => {
  const root = folder('kinds', AFTER);
  const open = [session('ended', root, { exited: true }), session('shell', root, { isPlainTerminal: true }), session('new', root, { _openedAt: null }), session('oc', root, { runtime: 'opencode' }), session('oc2', null, { runtime: 'opencode' })];
  assert.deepEqual(await restartOf(root, [], open), { sessions: [], openCode: 2, unread: [] });
  assert.deepEqual(await restartOf(root, [], open.slice(0, 3)), { sessions: [], openCode: 0, unread: [] });
});

test('a folder inside another, and a worktree outside all of them, load the local.sh of where they belong', async () => {
  const root = folder('project');
  const repo = repository('repo');
  const tree = worktree(repo, 'repo-fix');
  const inside = folder('repo/packages/a', AFTER);
  const other = folder('other', AFTER);
  const open = [session('tree', tree), session('inner', inside), session('top', repo.root)];
  assert.deepEqual(await staleIds(root, [attached(repo.root), attached(inside), attached(other)], open), ['inner']);
  folder('repo', AFTER);
  assert.deepEqual(await staleIds(root, [attached(repo.root), attached(inside)], open), ['tree', 'inner', 'top']);
  const second = worktree(repo, 'repo-second');
  folder('repo-second', AFTER);
  folder('repo', BEFORE);
  assert.deepEqual(await staleIds(root, [attached(second, 'worktree'), attached(repo.root)], [session('tree', tree)]), [], 'its main checkout before another worktree');
  assert.deepEqual(await staleIds(root, [attached(second, 'worktree')], [session('tree', tree)]), ['tree']);
});

test('a folder that cannot be looked at is told only to the sessions that load its local.sh', async () => {
  const [root, api] = [folder('sure', BEFORE), folder('web2', BEFORE)];
  const gone = path.join(base, 'gone');
  const folders = [attached(gone), attached(api)];
  assert.deepEqual((await restartOf(root, folders, [session('a', api), session('b', root)])).unread, []);
  const told = await restartOf(root, folders, [session('c', path.join(gone, 'src')), session('d', gone)]);
  assert.deepEqual(told, { sessions: [], openCode: 0, unread: [{ folder: gone, message: 'The folder gone is not there.' }] });
});

test('when a local.sh changed is told by its time alone, and a disk that does not say is an error', async () => {
  const root = folder('times', BEFORE);
  assert.equal(await changedAtOf(path.join(root, 'local.sh')), BEFORE * 1000);
  assert.deepEqual([await changedAtOf(path.join(root, 'none')), await changedAtOf(path.join(root, 'local.sh', 'x')), await changedAtOf(root)], [null, null, null]);
  let code;
  mock.method(fs.promises, 'stat', async () => {
    throw Object.assign(new Error('no'), { code });
  });
  for (code of ['EACCES', undefined]) {
    await assert.rejects(changedAtOf(path.join(root, 'local.sh')), { message: 'local.sh of the folder times cannot be looked at.' });
  }
});

test('the folders with a local.sh: each once, with whether git would commit it, and why one cannot be told', async () => {
  const { root } = repository('env');
  folder('env', BEFORE);
  const plain = folder('plain', BEFORE);
  const none = folder('none');
  fs.symlinkSync(none, path.join(base, 'none-link'), 'junction');
  const gone = path.join(base, 'gone');
  const envOf = async (own, folders) => (await envReader.read({ id: 'p1', root: own, folders }, {})).value.folders;
  assert.deepEqual(await envOf(root, [root, plain, none, path.join(base, 'none-link'), gone]), [
    { path: root, isOwn: true, hasFile: true, isIgnored: false },
    { path: plain, isOwn: false, hasFile: true, isIgnored: null },
    { path: none, isOwn: false, hasFile: false, isIgnored: null },
    { path: gone, isOwn: false, hasFile: false, isIgnored: null, unread: 'The folder gone is not there.' },
  ]);
  fs.writeFileSync(path.join(root, '.gitignore'), 'local.sh\n');
  assert.equal((await envOf(root, []))[0].isIgnored, true);
  await assert.rejects(envOf(gone, []), { message: 'The folder gone is not there.' }, 'none could be told');
});

test('the attached folders: in place or a worktree, and what is wrong with one', async () => {
  const [here, gone] = [folder('here'), path.join(base, 'gone')];
  const read = (folders) => foldersReader(() => folders).read({ id: 'p1' }, {});
  const { value } = await read([attached(here), { path: gone, mode: 'worktree', branch: 'fix' }]);
  assert.deepEqual(value.folders, [
    { path: here, name: 'here', isWorktree: false, branch: null },
    { path: gone, name: 'gone', isWorktree: true, branch: 'fix', trouble: { isGone: true, message: 'The folder gone is not there.' } },
  ]);
  mock.method(fs.promises, 'opendir', async () => {
    throw Object.assign(new Error('no'), { code: 'EACCES' });
  });
  assert.deepEqual((await read([attached(here)])).value.folders[0].trouble, { isGone: false, message: 'The folder here cannot be opened.' });
});

const askOf =
  (answers, asked = []) =>
  async (channel, ...args) => {
    asked.push([channel, ...args]);
    return answers[channel];
  };

test("the language servers of the project's languages, and none asked for while they are turned off", async () => {
  const server = (id, found, enabled, installed) => ({ id, label: id.toUpperCase(), found, enabled, installed });
  const answers = { 'get-language-servers': true, 'lsp-project-servers': [server('ts', true, true, true), server('py', true, false, true), server('go', true, true, false), server('rs', false, false, true)] };
  const read = () => lspReader.read({ id: 'p1' }, { ask: askOf(answers) });
  assert.deepEqual((await read()).value.servers, [
    { id: 'ts', label: 'TS', state: 'on' },
    { id: 'py', label: 'PY', state: 'off' },
    { id: 'go', label: 'GO', state: 'missing' },
  ]);
  answers['get-language-servers'] = false;
  assert.deepEqual(await read(), { off: 'The language servers are turned off in Settings › Editor.' });
  Object.assign(answers, { 'get-language-servers': true, 'lsp-project-servers': null });
  await assert.rejects(read(), { message: 'The computer did not list the language servers.' });
});

test("the agents' setup: how many files changed in each folder, the project's own by its name", async () => {
  let isOn = true;
  const ask = askOf({
    'count-agent-setup-changes': [
      { folder: '/work/one', files: 1 },
      { folder: '/work/api', files: 2 },
    ],
  });
  const read = () => setupReader(() => isOn).read({ id: 'p1', name: 'One', root: '/work/one' }, { ask });
  assert.deepEqual((await read()).value.folders, [
    { path: '/work/one', name: 'One', files: 1 },
    { path: '/work/api', name: 'api', files: 2 },
  ]);
  isOn = false;
  assert.deepEqual(await read(), { off: 'The check of the agent setup is turned off in Settings › Features.' });
});

test('the room in the database is measured with what is older than ninety days, from a midnight', async () => {
  const asked = [];
  const ask = askOf({ 'measure-project-data': { bytes: 5, actions: 1, sessions: 2, other: 3 } }, asked);
  assert.deepEqual((await spaceReader.read({ id: 'p1' }, { ask, now: () => new Date(2026, 11, 24, 15, 30).getTime() })).value, { bytes: 5, actions: 1, sessions: 2, days: 90 });
  assert.deepEqual(asked, [['measure-project-data', 'p1', new Date(2026, 8, 25).toISOString()]]);
});
