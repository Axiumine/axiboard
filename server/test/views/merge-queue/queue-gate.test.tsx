// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turning a merge queue on: what the computer lacks, what it meets and what is sent.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { NO_BRANCH, NO_REPOSITORY } from '@axiboard/shared/merge-queue-text';
import { QueueGate } from '../../../src/views/merge-queue/queue-gate';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { repositoryOf, setupOf, stateOf } from './fixtures';

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  readonly turnedOn: (readonly string[])[];
  readonly sent: () => unknown[];
}

interface Given {
  readonly activated?: unknown;
  readonly unsupported?: string;
}

async function show(t: TestContext, setup: unknown, { activated = { ok: true, repository: '/work/repo', warnings: ['No hooks.'] }, unsupported }: Given = {}): Promise<Shown> {
  const link = createFakeLink({ 'get-merge-queue-setup': setup, 'activate-merge-queue': activated });
  const turnedOn: (readonly string[])[] = [];
  const state = stateOf({ enabled: false, unsupported: unsupported ?? null });
  const screen = await renderInShell(<QueueGate projectId="p1" state={state} focused onTurnedOn={(warnings) => turnedOn.push(warnings)} />, createHosts(link, 'merge-queue.queue', {}), { width: 200, height: 50 });
  t.after(() => screen.destroy());
  return { screen, link, turnedOn, sent: () => link.callsOf('activate-merge-queue').map((params) => params[1]) };
}

const noticeOf = (screen: Rendered): string | undefined => screen.hosts.dialogs.notice.get()?.text;

test('a computer that cannot run a queue says why, and reads no set-up', async (t) => {
  const { screen, link } = await show(t, setupOf(), { unsupported: 'No merge queue on this system.' });
  const frame = await screen.frame();
  assert.match(frame, /Merge queue/);
  assert.match(frame, /No merge queue on this system\./);
  assert.equal(link.callsOf('get-merge-queue-setup').length, 0);
});

test('a missing program is named with how to install it, and ctrl+r checks again', async (t) => {
  const { screen, link } = await show(t, setupOf({ installed: false }));
  const frame = await screen.frame();
  assert.match(frame, /is not installed on this computer \(git-mq\)/);
  assert.match(frame, /cargo install git-mq/);
  await screen.press('ctrl+r');
  assert.equal(link.callsOf('get-merge-queue-setup').length, 2);
});

test('a project with no repository says so', async (t) => {
  const { screen } = await show(t, setupOf({ repositories: [] }));
  assert.ok((await screen.frame()).includes(NO_REPOSITORY));
});

test('the queue is turned on for the repository with the way its commits land', async (t) => {
  const { screen, sent, turnedOn } = await show(t, setupOf());
  const frame = await screen.frame();
  for (const part of [/Repository: \/work\/repo/, /checked on this computer with this command/, /npm run gate/, /Before you turn it on/, /Writes \.mq\.toml/]) assert.match(frame, part);
  await screen.press('ctrl+s');
  assert.deepEqual(turnedOn, [['No hooks.']]);
  await screen.press('right', 'ctrl+s');
  assert.deepEqual(sent(), [
    { repository: '/work/repo', landing: 'direct' },
    { repository: '/work/repo', landing: 'approve' },
  ]);
});

test('a refusal says why and turns nothing on', async (t) => {
  const { screen, turnedOn } = await show(t, setupOf(), { activated: { ok: false, error: 'No hooks could be written.' } });
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /Error: No hooks could be written\./);
  assert.deepEqual(turnedOn, []);
});

test('without a default branch or a check nothing is sent', async (t) => {
  const branchless = await show(t, setupOf({ repositories: [repositoryOf({ branch: null })] }));
  assert.ok((await branchless.screen.frame()).includes(NO_BRANCH));
  await branchless.screen.press('ctrl+s');
  assert.equal(noticeOf(branchless.screen), NO_BRANCH);
  assert.deepEqual(branchless.sent(), []);
  const unchecked = await show(t, setupOf({ repositories: [repositoryOf({ check: '', gate: '' })] }));
  assert.match(await unchecked.screen.frame(), /No command that checks this repository was found\./);
  await unchecked.screen.press('ctrl+s');
  assert.match(noticeOf(unchecked.screen) ?? '', /No command that checks this repository was found\./);
  assert.deepEqual(unchecked.sent(), []);
});

test("a repository with a file of its own, shared with another project, keeps that project's choice", async (t) => {
  const repository = repositoryOf({ check: '', ownConfig: '[gate]', shared: { projects: ['Other'], landing: 'integration' } });
  const { screen, sent } = await show(t, setupOf({ repositories: [repository] }));
  const frame = await screen.frame();
  assert.match(frame, /has its own \.mq\.toml/);
  assert.match(frame, /\[gate\]/);
  assert.match(frame, /The queue of this repository is on for Other/);
  await screen.press('ctrl+s');
  assert.deepEqual(sent(), [{ repository: '/work/repo', landing: 'integration' }]);
});

test('with several repositories one is chosen, and a way of landing that is not known is left', async (t) => {
  const first = { ...repositoryOf({ root: '/work/alpha' }), shared: { projects: ['Other'], landing: 'newer' } };
  const { screen, sent } = await show(t, { ...setupOf(), repositories: [first, repositoryOf({ root: '/work/beta' })] });
  assert.match(await screen.frame(), /‹ alpha ›/);
  await screen.press('right');
  assert.match(await screen.frame(), /‹ beta ›/);
  await screen.press('ctrl+s');
  assert.deepEqual(sent(), [{ repository: '/work/beta', landing: 'direct' }]);
});

test('choosing another repository keeps what its queue already does', async (t) => {
  const repositories = [repositoryOf({ root: '/work/alpha' }), repositoryOf({ root: '/work/beta', shared: { projects: ['Other'], landing: 'approve' } })];
  const { screen, sent } = await show(t, setupOf({ repositories }));
  await screen.press('right', 'ctrl+s');
  await screen.press('down', 'right', 'up', 'left', 'ctrl+s');
  assert.deepEqual(sent(), [
    { repository: '/work/beta', landing: 'approve' },
    { repository: '/work/alpha', landing: 'direct' },
  ]);
});
