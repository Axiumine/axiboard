// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of an action on screen, what it does with its repository, and the terminal it can open there.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ActionDialog, Acts } from '../../src/views/git/action-dialog';
import { ActionPanel } from '../../src/views/git/action-panel';
import { actsOn } from '../../src/views/git/acts';
import { readCheckout } from '../../src/views/git/checkout';
import { readMenuFacts, readRemoteFacts } from '../../src/views/git/menu-facts';
import { interactiveRebase } from '../../src/views/git/repo-terminal';
import type { Runner } from '../../src/views/git/runner';
import { createPreferences } from '../../src/ui/preferences';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { fakeShell } from '../support/shell-fake';
import { repository } from './git-fixtures';

const NO_ACTS: Acts = { run: () => Promise.resolve(''), confirm: () => Promise.resolve(true), moved: () => Promise.resolve(''), copy: () => undefined };

interface Shown {
  readonly screen: Rendered;
  readonly closed: () => number;
  readonly cancelled: () => number;
}

async function show(t: TestContext, dialog: ActionDialog, acts: Acts = NO_ACTS): Promise<Shown> {
  let closed = 0;
  let cancelled = 0;
  const hosts = createHosts(createFakeLink(), 'git.graph', {});
  const screen = await renderInShell(<ActionPanel dialog={dialog} acts={acts} focused onClose={() => (closed += 1)} onCancel={() => (cancelled += 1)} />, hosts, { width: 100, height: 24 });
  t.after(() => screen.destroy());
  return { screen, closed: () => closed, cancelled: () => cancelled };
}

const dialog = (extra: Partial<ActionDialog>): ActionDialog => ({ title: 'Do it', yes: 'Do', fields: () => [{ kind: 'switch', id: 'on', label: 'A switch', value: false }], submit: () => Promise.resolve(null), ...extra });

test('shows its note and fields, and closes once the button went through', async (t) => {
  const { screen, closed } = await show(t, dialog({ note: 'Mind this' }));
  const frame = await screen.frame();
  assert.match(frame, /Do it[\s\S]*Mind this[\s\S]*A switch[\s\S]*Do \(ctrl\+s\)/);
  await screen.press('ctrl+s');
  assert.equal(closed(), 1);
});

test('stays with what did not go through, or what was thrown, and escape leaves it', async (t) => {
  let tries = 0;
  const { screen, closed } = await show(t, dialog({ submit: () => (++tries === 1 ? Promise.resolve('denied') : Promise.reject(new Error('lost'))) }));
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Error: denied/);
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Error: lost/);
  await screen.press('escape');
  assert.equal(closed(), 1);
});

test('while it runs, esc cancels it', async (t) => {
  const { screen, cancelled, closed } = await show(t, dialog({ submit: () => new Promise(() => undefined) }));
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Running… \(esc cancels\)/);
  await screen.press('escape', 'x');
  assert.equal(cancelled(), 2);
  assert.equal(closed(), 0);
});

test('after a cancel, what the button would still run is not run', async (t) => {
  const ran: string[] = [];
  let end: ((why: string) => void) | undefined;
  const acts: Acts = {
    ...NO_ACTS,
    run: (actionId) => {
      ran.push(actionId);
      return new Promise((resolve) => (end = resolve));
    },
  };
  const submit = async (_values: unknown, on: Acts): Promise<string> => {
    const first = await on.run('one', {});
    const second = await on.run('two', {});
    return `${first} | ${second}`;
  };
  const { screen } = await show(t, dialog({ submit }), acts);
  await screen.press('ctrl+s', 'escape');
  await screen.run(() => end?.('stopped'));
  assert.match(await screen.frame(), /Error: stopped \| Cancelled: nothing more was run\./);
  assert.deepEqual(ran, ['one']);
});

test('a long error scrolls to its end with the page keys', async (t) => {
  const why = Array.from({ length: 40 }, (_, at) => `file-${at}.txt`).join('\n');
  const { screen } = await show(t, dialog({ submit: () => Promise.resolve(why) }));
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /file-0\.txt[\s\S]*A switch/);
  for (let page = 0; page < 12; page += 1) await screen.press('pagedown');
  assert.match(await screen.frame(), /file-39\.txt/);
  for (let page = 0; page < 12; page += 1) await screen.press('pageup');
  assert.match(await screen.frame(), /file-0\.txt/);
});

test('a long text is read in place of the fields, and left with escape or return', async (t) => {
  const body = Array.from({ length: 60 }, (_, at) => `note ${at}.`).join('\n');
  const { screen, closed } = await show(t, dialog({ body, fields: () => [] }));
  assert.match(await screen.frame(), /note 0\./);
  await screen.press('end');
  assert.match(await screen.frame(), /note 59\./);
  await screen.press('escape', 'return');
  assert.equal(closed(), 2);
});

test('a dialog with no field takes return, and shows its link', async (t) => {
  const { screen, closed } = await show(t, dialog({ fields: () => [], link: 'https://example.com/issues/1' }));
  assert.match(await screen.frame(), /https:\/\/example\.com\/issues\/1/);
  await screen.press('return');
  assert.equal(closed(), 1);
});

test('the acts run through the runner, ask with No first, and read the checkout again', async () => {
  const ran: unknown[] = [];
  const copied: string[] = [];
  const runner: Runner = {
    running: null,
    track: () => Promise.resolve(true),
    act: () => Promise.resolve(true),
    attempt: (action) => {
      ran.push(action);
      return Promise.resolve('');
    },
    cancel: () => undefined,
    cancelOwn: () => undefined,
  };
  const shell = fakeShell({ 'get-project-git-info': { repositories: [repository({ head: 'b' })] } }, [true]);
  const acts = actsOn({ link: shell.link, dialogs: shell.dialogs, runner, copy: (text) => copied.push(text), id: 'p', folder: '/work/app', seen: { branch: 'main', head: 'a' } }, 'Push Branch');
  assert.equal(await acts.run('pushBranch', { branch: 'main' }), '');
  assert.deepEqual(ran, [{ folder: '/work/app', label: 'Push Branch', actionId: 'pushBranch', params: { branch: 'main' } }]);
  assert.equal(await acts.confirm('Title', 'Text', 'Yes'), true);
  assert.equal(await acts.moved(), '');
  assert.match(await acts.moved(true), /another commit/);
  acts.copy('x');
  assert.deepEqual(copied, ['x']);
});

test('the checkout of a folder the computer does not list, or with no branch, is none', async () => {
  const of = (answer: unknown) => readCheckout(createFakeLink({ 'get-project-git-info': answer }), 'p', '/work/app');
  assert.deepEqual(await of({}), { branch: null, head: '' });
  assert.deepEqual(await of({ repositories: [repository({ detached: true, head: 'abc' })] }), { branch: null, head: 'abc' });
  assert.deepEqual(await of({ repositories: [repository({ branch: '' })] }), { branch: null, head: '' });
  await assert.rejects(of({ error: 'gone' }), /gone/);
});

test('what a menu is made from, where little can be read', async () => {
  const lost = (): Promise<never> => Promise.reject(new Error('lost'));
  const link = createFakeLink({ 'get-git-graph-remotes': lost, 'get-git-graph-global-preferences': lost, 'get-project-git-info': lost });
  const read = { slices: [], configs: {}, rows: [] };
  const facts = await readMenuFacts({ link, id: 'p', folder: '/work/app', hg: false }, read, []);
  assert.deepEqual(facts.head, { branch: null, head: '' });
  assert.deepEqual([facts.remotes, facts.preferences, facts.config, facts.refs, facts.untracked], [[], {}, {}, undefined, false]);
  await assert.rejects(readRemoteFacts({ link, id: 'p', folder: '/work/app', hg: false }, Promise.reject(new Error('no remotes'))), /no remotes/);
  const none = createFakeLink({ 'get-git-graph-remotes': {} }, { missing: ['get-git-graph-global-preferences'] });
  assert.deepEqual((await readRemoteFacts({ link: none, id: 'p', folder: '/work/app', hg: true })).remotes, []);
  const unread = repository();
  delete unread.changes;
  const untracked = await readMenuFacts({ link: createFakeLink({ 'get-git-graph-remotes': {}, 'get-git-graph-global-preferences': { preferences: 'no' }, 'get-project-git-info': {} }), id: 'p', folder: '/work/app', hg: false }, read, [unread]);
  assert.equal(untracked.untracked, false);
});

test('an interactive rebase that cannot be written says why, and one held says so and keeps the command', async () => {
  const deps = (answer: unknown, states: unknown[]) => {
    const shell = fakeShell({ 'run-git-graph-action': answer, 'launch-session': { sessionId: 't1' }, 'get-session-states': states, 'terminal-input': null });
    const copied: string[] = [];
    return { shell, copied, all: { ...shell, preferences: createPreferences(null), copy: (text: string) => copied.push(text) } };
  };
  const at = { id: 'p', folder: '/work/app' };
  assert.equal(await interactiveRebase(deps({ error: 'no such ref' }, []).all, at, {}), 'no such ref');
  assert.equal(await interactiveRebase(deps({ ok: true }, []).all, at, {}), 'Could not write the command of the rebase.');
  const held = deps({ ok: true, command: 'git rebase -i x' }, []);
  assert.equal(await interactiveRebase(held.all, at, {}), null);
  assert.deepEqual(held.copied, ['git rebase -i x']);
  assert.match(held.shell.noticed.join(), /not running/);
  const typed = deps({ ok: true, command: 'git rebase -i x' }, [{ sessionId: 't1' }]);
  assert.equal(await interactiveRebase(typed.all, at, {}), null);
  assert.match(typed.shell.noticed.join(), /read it, then press Enter/);
});
