// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several repositories together, what was shown last, and the remote the computer keeps for each (repo.tsx,
// repo-choice.ts).
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useEffect, type ReactNode } from 'react';
import { RepoGate, type Repo } from '../../../src/views/forges/repo';
import { preference } from '../../../src/ui/preferences';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../../support/render-view';
import { answer } from '../screen';

const DONE = '\u0000done';

const REMOTES: GitHubRemote[] = [
  { name: 'origin', host: 'example.test', slug: 'ann/tool' },
  { name: 'upstream', host: 'example.test', slug: 'bob/tool' },
];

const TWO = forgesAnswer([
  { path: '/work/alpha', github: true },
  { path: '/work/beta', github: true },
]);

function Probe({ repo, remotes }: Readonly<{ repo: Repo; remotes: boolean }>): ReactNode {
  useEffect(() => {
    if (remotes) for (const folder of repo.shown) repo.offerRemotes(REMOTES, 'origin', folder);
    // Offering the same again changes nothing.
  }, [remotes, repo]);
  return <text>{`shown [${repo.shown.join(' ')}] remotes [${repo.shown.map((folder) => repo.refOf(folder).remote ?? '-').join(' ')}]`}</text>;
}

async function show(t: TestContext, hosts: Hosts, remotes = false): Promise<Rendered> {
  const node = (
    <RepoGate target={{ projectId: 'p1' }} focused service="github" several>
      {(repo) => <Probe repo={repo} remotes={remotes} />}
    </RepoGate>
  );
  const screen = await renderInShell(node, hosts, { width: 160, height: 30 });
  t.after(screen.destroy);
  return screen;
}

const hostsWith = (link: FakeLink): Hosts => createHosts(link, 'test', {});

test('p ticks several, the last one stays, and the choice is remembered', async (t) => {
  const hosts = hostsWith(createFakeLink({ 'get-project-forges': TWO }));
  const screen = await show(t, hosts);
  assert.match(await screen.frame(), /shown \[\/work\/alpha]/);
  await screen.press('p');
  await answer(screen, '/work/beta');
  await answer(screen, DONE);
  assert.match(await screen.frame(), /shown \[\/work\/alpha \/work\/beta]/);
  assert.match(await screen.frame(), /alpha, beta/);
  await screen.press('p');
  await answer(screen, '/work/alpha');
  await answer(screen, '/work/beta');
  await answer(screen, DONE);
  assert.match(await screen.frame(), /shown \[\/work\/alpha \/work\/beta]/);
  await screen.press('p', 'escape');
  const again = await show(t, hosts);
  assert.match(await again.frame(), /shown \[\/work\/alpha \/work\/beta]/);
});

test('what was remembered is read as it should be', async (t) => {
  const link = createFakeLink({ 'get-project-forges': TWO });
  for (const stored of ['nonsense', { 'p1 github several': 'one' }, { 'p1 github several': [7, '/work/beta'] }]) {
    const hosts = hostsWith(link);
    hosts.stores.preferences.set(
      preference<unknown>('forgeShown', null, (value) => value),
      stored,
    );
    const screen = await show(t, hosts);
    assert.match(await screen.frame(), /shown \[\/work\/(alpha|beta)]/);
  }
});

test('the remote the computer keeps is read, and a change elsewhere is heard', async (t) => {
  const link = createFakeLink(
    { 'get-project-forges': TWO },
    {
      computer: {
        'get-chosen-remotes': [
          { projectId: 'p1', service: 'github', path: '/work/alpha', remote: 'upstream' },
          { projectId: 'p1', service: 'gitlab', path: '/work/alpha', remote: 'other' },
          { projectId: 'p2', service: 'github', path: '/work/alpha', remote: 'else' },
        ],
      },
    },
  );
  const screen = await show(t, hostsWith(link));
  assert.match(await screen.frame(), /remotes \[upstream]/);
  link.answer('get-chosen-remotes', [{ projectId: 'p1', service: 'github', path: '/work/alpha', remote: 'origin' }]);
  await screen.run(() => link.emit('chosen-remote-changed'));
  assert.match(await screen.frame(), /remotes \[origin]/);
});

test('remotes that cannot be read name none', async (t) => {
  for (const known of [{ error: 'no' }, undefined]) {
    const computer = known ? { 'get-chosen-remotes': known } : { 'get-chosen-remotes': () => Promise.reject(new Error('gone')) };
    const screen = await show(t, hostsWith(createFakeLink({ 'get-project-forges': TWO }, { computer })));
    assert.match(await screen.frame(), /remotes \[-]/);
  }
});

test('o asks which repository, then which remote', async (t) => {
  const link = createFakeLink({ 'get-project-forges': TWO, 'set-chosen-remote': { ok: true } });
  const hosts = hostsWith(link);
  hosts.stores.preferences.set(
    preference<unknown>('forgeShown', null, (value) => value),
    { 'p1 github several': ['/work/alpha', '/work/beta'] },
  );
  const screen = await show(t, hosts, true);
  await screen.press('o');
  await answer(screen, null);
  await screen.press('o');
  await answer(screen, '/work/beta');
  await answer(screen, null);
  assert.equal(link.callsOf('set-chosen-remote').length, 0);
  await screen.press('o');
  await answer(screen, '/work/beta');
  await answer(screen, 'upstream');
  assert.match(await screen.frame(), /remotes \[- upstream]/);
  assert.deepEqual(link.callsOf('set-chosen-remote'), [[{ projectId: 'p1', service: 'github', path: '/work/beta', remote: 'upstream' }]]);
  // A later choice of the desktop or a phone counts over the one picked here.
  link.answer('get-chosen-remotes', [{ projectId: 'p1', service: 'github', path: '/work/beta', remote: 'origin' }]);
  await screen.run(() => link.emit('chosen-remote-changed'));
  assert.match(await screen.frame(), /remotes \[- origin]/);
});

test('until the computer says which remotes it keeps, the repository is loading', async (t) => {
  const computer = { 'get-chosen-remotes': () => new Promise(() => undefined) };
  const screen = await show(t, hostsWith(createFakeLink({ 'get-project-forges': TWO }, { computer })));
  assert.match(await screen.frame(), /Loading…/);
  assert.doesNotMatch(await screen.frame(), /remotes \[/);
});
