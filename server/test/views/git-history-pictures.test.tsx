// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Authors' pictures and the GitLab they come from, what the History keeps on this terminal, and a comparison with the
// working tree.
import { ImageRenderable, type Renderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { Avatar } from '../../src/views/git/avatar';
import { useRefPicks } from '../../src/views/git/graph-picks';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../support/fake-link';
import { assertInOrder } from '../support/in-order';
import { png } from '../support/png';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { commit, graphData, keys, open, repository, type Opened } from './git-fixtures';
import { answer, notice, titleOfDialog } from './screen';

async function show(t: TestContext, node: ReactNode, link: FakeLink = createFakeLink()): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(link, 'test', {}), { width: 60, height: 10 });
  t.after(() => screen.destroy());
  return screen;
}

const imagesIn = (node: Renderable): ImageRenderable[] => (node instanceof ImageRenderable ? [node] : node.getChildren().flatMap(imagesIn));

/** The terminal says, after the first screen, that it draws images. */
const drawsImages = (screen: Rendered): Promise<void> =>
  screen.run(() => {
    Object.defineProperty(screen.setup.renderer, 'capabilities', { configurable: true, get: () => ({ image_protocol: 'kitty', multiplexer: 'none' }) });
    screen.setup.renderer.emit('capabilities');
  });

const pictured = (computer: NonNullable<FakeLinkOptions['computer']>): FakeLink => createFakeLink({}, { computer });

test('where the terminal draws images, a picture is fetched once for each address', async (t) => {
  const link = pictured({ 'get-git-graph-avatar-url': { ok: true, picture: png(4, 4) } });
  const screen = await show(
    t,
    <box flexDirection="column">
      <Avatar id="p" folder="/work/app" email="once@example.com" />
      <Avatar id="p" folder="/work/app" email="once@example.com" />
    </box>,
    link,
  );
  assert.match(await screen.frame(), /O/);
  assert.equal(link.callsOf('get-git-graph-avatar-url').length, 0);
  await drawsImages(screen);
  await screen.frame();
  assert.equal(imagesIn(screen.setup.renderer.root).length, 2);
  assert.deepEqual(link.callsOf('get-git-graph-avatar-url'), [['p', '/work/app', 'once@example.com']]);
});

test('an address with no picture, or one that cannot be read, keeps its initial; no address is not asked', async (t) => {
  const link = pictured({ 'get-git-graph-avatar-url': (_id: unknown, _folder: unknown, email: unknown) => (email === 'none@example.com' ? { ok: true } : Promise.reject(new Error('lost'))) });
  const screen = await show(
    t,
    <box flexDirection="column">
      <Avatar id="p" folder="/work/app" email="none@example.com" />
      <Avatar id="p" folder="/work/app" email="lost@example.com" />
      <Avatar id="p" folder="/work/app" email="" />
    </box>,
    link,
  );
  await drawsImages(screen);
  const frame = await screen.frame();
  assertInOrder(frame, 'N', 'L', '?');
  assert.equal(imagesIn(screen.setup.renderer.root).length, 0);
  assert.equal(link.callsOf('get-git-graph-avatar-url').length, 2);
});

function Kept(): ReactNode {
  const picks = useRefPicks('p');
  return <text>{`${picks.sort} ${JSON.stringify(picks.tagsOf('/work/app'))}`}</text>;
}

test('what was kept on this terminal is taken only as it should be', async (t) => {
  const screen = await show(t, <Kept />);
  const keep = (value: Record<string, unknown>): Promise<void> => screen.run(() => screen.hosts.stores.preferences.kept.set(() => value));
  await keep({ graphTags: 'odd', graphRefSort: 5 });
  assert.match(await screen.frame(), /1 "all"/);
  await keep({ graphTags: { 'p\n/work/app': ['v1', 2], 'p\n/work/lib': 'odd' }, graphRefSort: -1 });
  assert.match(await screen.frame(), /-1 \["v1"\]/);
});

const settings = (extra: Answers = {}, host: unknown = 'git.example.com', computer: unknown = { ok: true }): Promise<Opened> =>
  open(
    'git.settings',
    {
      'get-project-vcs': { ok: true, git: true, hg: false },
      'get-project-git-info': { repositories: [repository()] },
      'get-git-graph-repo-config': { config: { avatarsSelfHostedGitLabHost: host } },
      'get-git-graph-remotes': { remotes: [] },
      'get-git-graph-global-preferences': { preferences: {} },
      ...extra,
    },
    { computer: { 'confirm-git-graph-avatars-gitlab-host': computer } },
  );

const sent = (opened: Opened): unknown[] => opened.link.callsOf('confirm-git-graph-avatars-gitlab-host').map((call) => call[2]);

/** ctrl+g, then what is written in the field. */
async function typed(opened: Opened, host: string | null): Promise<void> {
  await keys(opened, 'ctrl+g');
  await answer(opened, host);
  await opened.see();
}

test("a GitLab host is set after the desktop's question, and cleared without one", async () => {
  const opened = await settings();
  await typed(opened, null);
  await typed(opened, ' git.example.com ');
  await typed(opened, 'other.example.com');
  assert.equal(titleOfDialog(opened), 'Confirm Self-Hosted GitLab Host');
  const [question] = opened.hosts.dialogs.asked.get();
  assert.ok(question?.kind === 'confirm' && question.allows);
  assert.match(question.text, /commit author email addresses to "other\.example\.com"/);
  await answer(opened, false);
  await opened.see();
  assert.deepEqual(sent(opened), []);
  await typed(opened, 'other.example.com');
  await answer(opened, true);
  await opened.see();
  assert.equal(notice(opened), 'Saved');
  await typed(opened, '');
  assert.deepEqual(sent(opened), ['other.example.com', null]);
  await opened.destroy();
});

test('a host the computer does not take is said', async () => {
  for (const [said, computer] of [
    ['The host was not set', { cancelled: true }],
    ['bad host', { error: 'bad host' }],
  ] as const) {
    const opened = await settings({}, null, computer);
    await typed(opened, 'git.example.com');
    await answer(opened, true);
    await opened.see();
    assert.ok((notice(opened) ?? '').includes(said), said);
    await opened.destroy();
  }
});

test('a comparison with the working tree offers no working file and no whole file of a changed one', async () => {
  const opened = await open('git.graph', {
    'get-project-vcs': { ok: true, git: true, hg: false },
    'get-project-git-info': { repositories: [repository()] },
    'get-project-git-graph': graphData({ stashes: [], commits: [commit('head', [], { isHead: true })] }),
    'get-git-graph-repo-config': { config: {} },
    'get-git-graph-global-preferences': {},
    'get-git-graph-compare-detail': { ok: true, files: [{ path: 'notes.unknown', oldPath: null, status: 'modified', insertions: 1, deletions: 0 }] },
    'get-git-graph-file-diff-between': { ok: true, oldContent: 'a\n', newContent: 'b\n' },
  });
  await keys(opened, 'space', 'down', 'space', 'c', 'return', '.');
  const menu = await opened.see();
  assert.match(menu, /View Diff/);
  assert.doesNotMatch(menu, /Working File|at this Revision|Reset File/);
  await opened.destroy();
});

test('a commit with no files takes no key of a file', async () => {
  const opened = await open('git.graph', {
    'get-project-vcs': { ok: true, git: true, hg: false },
    'get-project-git-info': { repositories: [repository()] },
    'get-project-git-graph': graphData({ stashes: [], uncommitted: null }),
    'get-git-graph-repo-config': { config: {} },
    'get-git-graph-global-preferences': {},
    'get-git-graph-commit-detail': { ok: true, commit: { ...commit('merge', []), committerName: 'Bo', committerEmail: 'bo@example.com', body: '' }, files: [] },
    'get-git-graph-file-at-revision': { ok: true },
  });
  await keys(opened, 'return', 'right', '.', 'space', 'o', 'w', 't');
  assert.equal(titleOfDialog(opened), undefined);
  assert.match(await opened.see(), /No files changed/);
  await opened.destroy();
});

test('All and None of one repository act on nothing while no name is listed', async () => {
  const repos = [repository({ path: '/work/one' }), repository({ path: '/work/two' })];
  const opened = await open('git.graph', {
    'get-project-vcs': { ok: true, git: true, hg: false },
    'get-project-git-info': { repositories: repos },
    'get-project-git-graph': graphData({ refs: null }),
    'get-git-graph-repo-config': { config: {} },
    'get-git-graph-global-preferences': {},
  });
  await keys(opened, 'o', 'down', 'return', 'b', 'shift+a', 'shift+d');
  assert.equal(opened.link.callsOf('set-git-graph-repo-config').length, 0);
  await opened.destroy();
});

/** More pictures than an emitter takes listeners before it warns, on a screen that is OpenTUI's. */
test('a screen of pictures warns of nothing, and an answer that comes after they went is dropped', async (t) => {
  const warnings: string[] = [];
  const hear = (warning: Error): void => {
    warnings.push(warning.name);
  };
  process.on('warning', hear);
  t.after(() => {
    process.off('warning', hear);
  });
  const answers: ((value: unknown) => void)[] = [];
  const link = pictured({ 'get-git-graph-avatar-url': () => new Promise((resolve) => answers.push(resolve)) });
  const screen = await renderInShell(
    <box flexDirection="column">
      {Array.from({ length: 12 }, (_, at) => `a${at}@example.com`).map((email) => (
        <Avatar key={email} id="late" folder="/work/app" email={email} />
      ))}
    </box>,
    createHosts(link, 'test', {}),
    { width: 20, height: 14 },
  );
  await drawsImages(screen);
  await screen.frame();
  assert.equal(answers.length, 12);
  await screen.destroy();
  for (const answer of answers) answer({ picture: png(4, 4) });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(!warnings.includes('MaxListenersExceededWarning'));
});
