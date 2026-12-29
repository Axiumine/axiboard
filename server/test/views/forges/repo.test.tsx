// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repository a forge view reads (src/views/forges/repo.tsx).
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useState } from 'react';
import type { ViewTarget } from '../../../src/ui/contract';
import { RepoGate, useRemotes, withRemote, type Repo, type Service } from '../../../src/views/forges/repo';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer, REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

interface Offer {
  readonly remotes?: GitHubRemote[] | undefined;
  readonly remote?: string | undefined;
}

interface Seen {
  repo?: Repo;
  offer?: (answer: Offer) => void;
}

function Probe({ repo, seen }: { readonly repo: Repo; readonly seen: Seen }) {
  const [answer, setAnswer] = useState<Offer>();
  seen.repo = repo;
  seen.offer = setAnswer;
  useRemotes(repo, answer);
  return <text>{`at [${repo.ref.folder}] remote [${repo.ref.remote ?? '-'}]`}</text>;
}

async function show(t: TestContext, link: FakeLink, service: Service = 'github', target: ViewTarget = { projectId: 'p1' }): Promise<Rendered & { seen: Seen }> {
  const seen: Seen = {};
  const node = (
    <RepoGate target={target} focused service={service}>
      {(repo) => <Probe repo={repo} seen={seen} />}
    </RepoGate>
  );
  const screen = await renderInShell(node, createHosts(link, 'test', target), { width: 200, height: 30 });
  t.after(() => screen.destroy());
  return { ...screen, seen };
}

const answering = (answer: unknown): FakeLink => createFakeLink({ 'get-project-forges': answer });

test('withRemote adds the remote only when one was chosen', () => {
  assert.deepEqual(withRemote(REF, { kind: 'labels' }), { kind: 'labels' });
  assert.deepEqual(withRemote({ ...REF, remote: 'fork' }, { kind: 'labels' }), { remote: 'fork', kind: 'labels' });
});

test('it says what it is loading, and why it could not be read', async (t) => {
  const waiting = await show(
    t,
    answering(() => new Promise(() => undefined)),
  );
  assert.match(await waiting.frame(), /Loading…/);
  const github = await show(t, answering({ ok: false }));
  assert.match(await github.frame(), /Error: GitHub could not be read\./);
  const gitlab = await show(t, answering({ ok: false }), 'gitlab');
  assert.match(await gitlab.frame(), /Error: GitLab could not be read\./);
});

test('with no repository of the service it says why, and r reads again', async (t) => {
  const link = answering(forgesAnswer([{ path: '/work/repo', gitlab: true }]));
  const screen = await show(t, link);
  assert.match(await screen.frame(), /No repository of this project has a GitHub remote\./);
  await screen.press('r');
  assert.equal(link.callsOf('get-project-forges').length, 2);
});

test('GitLab says how to sign in to a host it does not know, else that there is no remote', async (t) => {
  const unknown = await show(t, answering(forgesAnswer([{ path: '/work/repo', otherHosts: ['git.example.test'] }])), 'gitlab');
  assert.match(await unknown.frame(), /"glab auth login --hostname git\.example\.test", then press r\./);
  const none = await show(t, answering({ ok: true }), 'gitlab');
  assert.match(await none.frame(), /No repository of this project has a GitLab remote\./);
});

test('an answer with nothing in it draws nothing', async (t) => {
  const screen = await show(t, answering(''));
  assert.doesNotMatch(await screen.frame(), /Loading|Error|No repository|at \[/);
});

test('one repository needs no choice, even with no project and no path', async (t) => {
  const link = answering({ ok: true, repositories: [{ github: true, gitlab: false, otherHosts: [] }] });
  const screen = await show(t, link, 'github', {});
  assert.match(await screen.frame(), /at \[\] remote \[-\]/);
  assert.deepEqual(link.callsOf('get-project-forges'), [['']]);
  assert.equal(screen.seen.repo?.ref.projectId, '');
  assert.deepEqual(screen.hints(), []);
});

const TWO = forgesAnswer([
  { path: '/work/alpha', github: true },
  { path: '/work/beta', github: true },
]);

test('the folder asked for is read first, and p chooses another', async (t) => {
  const screen = await show(t, answering(TWO), 'github', { projectId: 'p1', folder: '/work/beta' });
  assert.match(await screen.frame(), /at \[\/work\/beta\]/);
  assert.ok(screen.hints().some((hint) => hint.label === 'repository'));
  await screen.press('p', 'escape');
  assert.match(await screen.frame(), /at \[\/work\/beta\]/);
  await screen.press('p');
  await screen.click('/work/alpha');
  assert.match(await screen.frame(), /at \[\/work\/alpha\]/);
});

test('a folder that is not of the service gives the first one', async (t) => {
  const screen = await show(t, answering(TWO), 'github', { projectId: 'p1', folder: '/work/gone' });
  assert.match(await screen.frame(), /at \[\/work\/alpha\]/);
});

const REMOTES: GitHubRemote[] = [
  { name: 'origin', host: 'example.test', slug: 'ann/tool' },
  { name: 'upstream', host: 'example.test', slug: 'bob/tool' },
];

test('the remotes an answer names are offered by o', async (t) => {
  const link = answering(forgesAnswer([{ path: '/work/alpha', github: true }]));
  const screen = await show(t, link);
  await screen.run(() => screen.seen.offer?.({ remotes: REMOTES }));
  assert.ok(screen.hints().some((hint) => hint.label === 'remote'));
  await screen.run(() => screen.seen.offer?.({ remotes: REMOTES, remote: 'origin' }));
  assert.match(await screen.frame(), /remote origin/);
  await screen.run(() => screen.seen.offer?.({ remotes: REMOTES, remote: 'origin' }));
  assert.match(await screen.frame(), /remote origin/);
  await screen.press('o', 'escape');
  assert.match(await screen.frame(), /remote \[-\]/);
  link.answer('set-chosen-remote', { ok: true });
  await screen.press('o');
  await screen.click('example.test/bob/tool');
  assert.match(await screen.frame(), /remote \[upstream\]/);
  assert.deepEqual(link.callsOf('set-chosen-remote'), [[{ projectId: 'p1', service: 'github', path: '/work/alpha', remote: 'upstream' }]]);
  await screen.run(() => screen.seen.offer?.({}));
  assert.ok(!screen.hints().some((hint) => hint.label === 'remote'));
});

test('while glab has not said what the hosts are, it asks again', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const link = answering({ ...forgesAnswer([]), isAsking: true });
  const screen = await show(t, link, 'gitlab');
  link.answer('get-project-forges', forgesAnswer([{ path: '/work/repo', gitlab: true }]));
  await screen.run(() => t.mock.timers.tick(3000));
  assert.match(await screen.frame(), /at \[\/work\/repo\]/);
  await screen.run(() => t.mock.timers.tick(6000));
  assert.equal(link.callsOf('get-project-forges').length, 2);
});

test('a remote the computer does not keep is said', async (t) => {
  const link = answering(forgesAnswer([{ path: '/work/alpha', github: true }]));
  link.answer('set-chosen-remote', { error: 'No such remote' });
  const screen = await show(t, link);
  await screen.run(() => screen.seen.offer?.({ remotes: REMOTES }));
  await screen.press('o');
  await screen.click('example.test/bob/tool');
  assert.match(await screen.frame(), /No such remote/);
  link.answer('set-chosen-remote', () => {
    throw new Error('The engine is gone');
  });
  await screen.press('o');
  await screen.press('o');
  await screen.click('example.test/ann/tool');
  assert.match(await screen.frame(), /The engine is gone/);
});

test('a GitLab view says what stands in its way, and r reads it again', async (t) => {
  const link = answering(forgesAnswer([{ path: '/work/repo', gitlab: true }]));
  link.answer('get-gitlab-status', { state: 'signed-out', error: 'Sign in with "glab auth login".', target: {}, hosts: [] });
  const screen = await show(t, link, 'gitlab');
  const frame = await screen.frame();
  assert.match(frame, /Not signed in/);
  assert.match(frame, /glab auth login/);
  assert.doesNotMatch(frame, /at \[/);
  link.answer('get-gitlab-status', { state: 'ready', target: {}, hosts: [] });
  await screen.press('r');
  assert.match(await screen.frame(), /at \[\/work\/repo\]/);
});
