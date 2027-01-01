// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs on a repository after its view was left, or from another window: shown, stopped, and how it ended said.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { GitEnded, GitRunning } from '../../src/link/link';
import type { ActionDialog, Acts } from '../../src/views/git/action-dialog';
import { ActionPanel } from '../../src/views/git/action-panel';
import { ChangesView } from '../../src/views/git/changes-view';
import { Away } from '../support/away';
import { createFakeLink, type Answers } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { graphData, keys, open, repository, type Opened } from './git-fixtures';

const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-project-git-diff': { ok: true, diff: '', diffId: 'd'.repeat(40) },
  'get-project-git-graph': graphData(),
  'get-git-graph-repo-config': { config: {} },
  'get-git-graph-global-preferences': {},
  'get-git-graph-remotes': { remotes: [{ name: 'origin', url: 'https://example.com/r.git' }] },
  'commit-project-git-staged': () => new Promise(() => undefined),
  'cancel-git-graph-action': null,
  ...extra,
});

const runOf = (actionId: string, lines: readonly string[] = []): GitRunning => ({ id: 'held', folder: '/work/app', actionId, lines });

const ended = (extra: Partial<GitEnded> = {}): GitEnded => ({ id: 'held', folder: '/work/app', actionId: 'commitStaged', error: '', mine: false, ...extra });

interface Held {
  readonly opened: Opened;
  /** Changes what runs, and says so as the program does. */
  readonly set: (runs: readonly GitRunning[], ...told: readonly unknown[]) => Promise<string>;
}

async function held(viewId: string, runs: readonly GitRunning[]): Promise<Held> {
  let now = runs;
  const opened = await open(viewId, answers(), { target: { projectId: 'held' }, running: () => now });
  const set: Held['set'] = async (next, ...told) => {
    now = next;
    await opened.run(() => opened.link.emit('git-running-changed', ...told));
    return opened.see();
  };
  return { opened, set };
}

const cancelled = (opened: Opened): unknown[] => opened.link.callsOf('cancel-git-graph-action').map((call) => [...call]);

test('a view come back to shows the commit that runs, its output and how to stop it', async () => {
  const { opened, set } = await held('git.changes', [runOf('commitStaged', ['lint: waiting'])]);
  const screen = await opened.see();
  assert.match(screen, /Commit in app… lint: waiting \(x cancels\)/);
  assert.match(screen, /Committing…/);
  assert.match(screen, /esc stops git and its hooks/);
  // A commit runs: none is sent over it.
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('commit-project-git-staged').length, 0);
  assert.match(await set([runOf('commitStaged', ['lint: waiting', 'still waiting'])]), /still waiting/);
  await keys(opened, 'escape');
  assert.deepEqual(cancelled(opened), [['held', '/work/app', 'commitStaged']]);
  // It goes through: the panel closes, and a window that did not send it says so.
  const after = await set([], ended());
  assert.match(after, /Commit in app: done/);
  assert.doesNotMatch(after, /Committing|esc stops/);
  await opened.destroy();
});

test('one that fails leaves the message to send again; the window that started it hears it from its call', async () => {
  const { opened, set } = await held('git.changes', [runOf('commitStaged')]);
  await set([runOf('commitStaged')], ended({ id: 'another', error: 'not of this project' }));
  assert.doesNotMatch(await set([runOf('commitStaged')]), /not of this project/);
  const failed = await set([], ended({ error: 'hook failed' }));
  assert.match(failed, /Commit in app: hook failed/);
  assert.match(failed, /ctrl\+s commits/);
  assert.doesNotMatch(await set([], ended({ mine: true, error: 'said by the call' })), /said by the call/);
  await opened.destroy();
});

test('a commit that starts while the view is open is said on its line and takes no panel', async () => {
  const { opened, set } = await held('git.changes', []);
  const screen = await set([runOf('commitStaged')]);
  assert.match(screen, /Commit in app… \(x cancels\)/);
  assert.doesNotMatch(screen, /Committing…/);
  await keys(opened, 'x');
  assert.deepEqual(cancelled(opened), [['held', '/work/app', 'commitStaged']]);
  await opened.destroy();
});

test('what ends while the view runs something of its own leaves that running', async () => {
  const { opened, set } = await held('git.changes', []);
  opened.link.answer('run-git-graph-action', () => new Promise(() => undefined));
  await keys(opened, 'f');
  const before = opened.link.callsOf('get-project-git-info').length;
  assert.match(await set([], ended({ actionId: 'pushBranch', error: 'rejected' })), /Fetch…/);
  assert.match(await opened.see(), /Push in app: rejected/);
  assert.equal(opened.link.callsOf('get-project-git-info').length, before);
  await opened.destroy();
});

test('the end of its own commit, and of others, leaves a panel to its call', async () => {
  const { opened, set } = await held('git.changes', []);
  await keys(opened, 'c');
  await opened.type('message');
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('commit-project-git-staged').length, 1);
  assert.match(await set([], ended({ mine: true })), /Committing…/);
  assert.match(await set([], ended({ folder: '/work/other', mine: true })), /Committing…/);
  assert.match(await set([], ended({ actionId: 'pushBranch', mine: true })), /Committing…/);
  await opened.destroy();
});

test('History and the remotes say what runs on the repository, and x cancels it', async () => {
  const history = await held('git.graph', [runOf('cherryPickCommit')]);
  assert.match(await history.opened.see(), /Cherry pick commit in app…/);
  await keys(history.opened, 'x');
  assert.deepEqual(cancelled(history.opened), [['held', '/work/app', 'cherryPickCommit']]);
  await history.opened.destroy();
  const settings = await held('git.settings', [runOf('pushBranch')]);
  await keys(settings.opened, 'ctrl+n');
  assert.match(await settings.opened.see(), /Push in app…/);
  await keys(settings.opened, 'x');
  assert.deepEqual(cancelled(settings.opened), [['held', '/work/app', 'pushBranch']]);
  await settings.opened.destroy();
});

async function changes(t: TestContext, extra: Answers): Promise<Rendered> {
  const link = createFakeLink(answers(extra));
  const screen = await renderInShell(
    <Away>
      <ChangesView target={{ projectId: 'left' }} focused />
    </Away>,
    createHosts(link, 'git.changes', { projectId: 'left' }),
    { width: 120, height: 36 },
  );
  t.after(screen.destroy);
  await screen.frame();
  return screen;
}

test('a commit that ends while its view is away is said', async (t) => {
  let done: ((value: unknown) => void) | undefined;
  const screen = await changes(t, { 'commit-project-git-staged': () => new Promise((resolve) => (done = resolve)) });
  await screen.press('c');
  await screen.type('message');
  await screen.press('ctrl+s', 'ctrl+l');
  await screen.run(() => done?.({ ok: true, hash: 'c'.repeat(40) }));
  assert.match(await screen.frame(), /Committed cccccccc to main: message/);
});

test('the dialog of an action says how it ended when its view was left', async (t) => {
  for (const [result, said] of [
    [{ error: 'rejected' }, /rejected/],
    [{ ok: true }, /: done/],
  ] as const) {
    let done: ((value: unknown) => void) | undefined;
    const screen = await changes(t, { 'run-git-graph-action': () => new Promise((resolve) => (done = resolve)) });
    await screen.press('shift+p');
    await screen.frame();
    await screen.press('ctrl+s', 'ctrl+l');
    await screen.run(() => done?.(result));
    assert.match(await screen.frame(), said);
  }
});

const ACTS: Omit<Acts, 'run'> = { confirm: () => Promise.resolve(true), moved: () => Promise.resolve(''), copy: () => undefined };

test('stopped from elsewhere, an action of several runs runs no more, and one with no words says none', async (t) => {
  const ran: string[] = [];
  let release: (() => void) | undefined;
  const acts: Acts = {
    ...ACTS,
    run: (actionId) => {
      ran.push(actionId);
      return Promise.resolve('The push was cancelled. What was already sent may have arrived. main on origin is at 1234567 now.');
    },
  };
  const dialog: ActionDialog = {
    title: 'Push twice',
    yes: 'Push',
    fields: () => [],
    submit: async (_values, given) => {
      await given.run('pushBranch', {});
      await given.run('pushBranch', {});
      await new Promise<void>((resolve) => (release = resolve));
      return '';
    },
  };
  const screen = await renderInShell(
    <Away>
      <ActionPanel dialog={dialog} acts={acts} focused onClose={() => undefined} onCancel={() => undefined} />
    </Away>,
    createHosts(createFakeLink(), 'git.changes', {}),
  );
  t.after(screen.destroy);
  await screen.press('return', 'ctrl+l');
  await screen.run(() => release?.());
  assert.deepEqual(ran, ['pushBranch']);
  assert.doesNotMatch(await screen.frame(), /Push twice/);
});

test('a task with no dialog says that it went through, once its view was left', async (t) => {
  let done: ((value: unknown) => void) | undefined;
  const screen = await changes(t, { 'pull-project-git-branch': () => new Promise((resolve) => (done = resolve)) });
  await screen.press('p');
  await screen.run(() => done?.({ ok: true }));
  assert.doesNotMatch(await screen.frame(), /Pull: done/);
  await screen.press('p', 'ctrl+l');
  await screen.run(() => done?.({ ok: true }));
  assert.match(await screen.frame(), /Pull: done/);
});

test('a dialog cancelled before it runs anything stops no run of another', async () => {
  const { opened } = await held('git.graph', [runOf('cherryPickCommit')]);
  await keys(opened, 'down', 'down', 'down', '.');
  await opened.type('feat: Merge into current');
  await keys(opened, 'return');
  // The checkout is read again before the merge: this one never answers.
  opened.link.answer('get-project-git-info', () => new Promise(() => undefined));
  assert.match(await keys(opened, 'ctrl+s'), /Running… \(esc cancels\)/);
  await keys(opened, 'escape');
  assert.deepEqual(cancelled(opened), []);
  await opened.destroy();
});

const twoRepositories = { 'get-project-git-info': { repositories: [repository(), repository({ path: '/work/other' })] } };

test('with several repositories the line and x are of the one under the cursor', async () => {
  const running = (): GitRunning[] => [{ ...runOf('pushBranch'), folder: '/work/other' }, runOf('fetchAllRemotes')];
  const opened = await open('git.changes', answers(twoRepositories), { target: { projectId: 'held' }, running });
  assert.match(await opened.see(), /Fetch in app…/);
  await keys(opened, 'x');
  assert.deepEqual(cancelled(opened), [['held', '/work/app', 'fetchAllRemotes']]);
  await opened.destroy();
});

test('a commit of a repository the view does not show takes no panel and no key', async () => {
  const running = (): GitRunning[] => [{ ...runOf('commitStaged'), folder: '/work/other' }];
  const opened = await open('git.changes', answers(twoRepositories), { target: { projectId: 'held', folder: '/work/app' }, running });
  assert.doesNotMatch(await opened.see(), /Committing…/);
  assert.match(await keys(opened, 'c'), /1 staged file on main of work\/app/);
  await opened.destroy();
});
