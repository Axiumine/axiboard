// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of a request (conflicts.tsx): reading, choosing, committing after a yes, or asking an agent.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ConflictFile } from '@axiboard/shared/remote/dto-conflicts';
import type { Conflicted } from '../../../src/views/forges/conflict-state';
import { ConflictsPage } from '../../../src/views/forges/conflicts';
import { createFakeLink, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { answer, titleOfDialog, notice } from '../screen';

const COMMITS = { base: 'a'.repeat(40), head: 'b'.repeat(40) };

const block = (line: number, base: string[] | null = ['old line']) => ({ line, before: ['above'], ours: ['their side'], base, theirs: ['our side'], after: ['below'] });

const PLAIN: ConflictFile = { path: 'latin.txt', messages: [], blocks: [block(1)], resolve: 'blocks', editable: false };
const BLOCKS: ConflictFile = { path: 'src/a.ts', messages: ['CONFLICT (content)'], blocks: [block(3), { ...block(9, null), before: [], after: [], ours: [] }], resolve: 'blocks', editable: true };
const SIDES: ConflictFile = { path: 'gone.ts', messages: [], blocks: [], resolve: 'sides', gone: 'theirs' };
const STUCK: ConflictFile = { path: 'pic.png', messages: [], blocks: [], note: 'binary', cut: true };

let round = 0;
/** A request of its own for each test: what was read of one is kept. */
const asked = (over: Partial<Conflicted> = {}): Conflicted => {
  round += 1;
  return { ref: { projectId: 'p1', folder: '/work/repo', remote: undefined }, forge: 'github', number: round, base: 'main', branch: 'feature', head: 'b'.repeat(40), project: 'o/r', ...over };
};

const linkWith = (files: ConflictFile[], more = 0, options: FakeLinkOptions = {}): FakeLink => createFakeLink({ 'get-pull-conflicts': { ok: true, files, more, commits: COMMITS } }, options);

async function show(t: TestContext, link: FakeLink, of = asked(), width = 140): Promise<Rendered> {
  const screen = await renderInShell(<ConflictsPage asked={of} focused />, createHosts(link, 'test', {}), { width, height: 45 });
  t.after(screen.destroy);
  return screen;
}

test('each conflict shows its sides, takes a choice, and the merge is pushed after a yes', async (t) => {
  const link = linkWith([BLOCKS, SIDES], 0, { computer: { 'resolve-pull-conflicts': { ok: true, branch: 'feature', commit: '0123456789' } } });
  const screen = await show(t, link);
  const frame = await screen.frame();
  for (const part of [/Conflicts of #\d+ · feature into main/, /src\/a\.ts · line 3/, /CONFLICT \(content\)/, /Common ancestor/, /This branch/, /0 of 3 chosen/]) assert.match(frame, part);

  await screen.press('c');
  assert.equal(notice(screen), 'Choose for every conflict first');
  await screen.press('t', 'down', 'b');
  assert.match(await screen.frame(), /2 of 3 chosen/);
  await screen.press('a', 'e');
  assert.equal(titleOfDialog(screen), 'Text for the conflict at line 9');
  await answer(screen, 'typed');
  assert.match(await screen.frame(), /Edited/);
  await screen.press('down', 't', 'b');
  assert.match(await screen.frame(), /3 of 3 chosen/);

  await screen.press('c');
  assert.equal(titleOfDialog(screen), 'Commit and push');
  await answer(screen, false);
  assert.equal(link.callsOf('resolve-pull-conflicts').length, 0);
  await screen.press('c');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('resolve-pull-conflicts')[0]?.[2], {
    forge: 'github',
    remote: undefined,
    number: round,
    base: 'main',
    commits: COMMITS,
    files: [
      { path: 'src/a.ts', blocks: ['ours', { text: 'typed' }] },
      { path: 'gone.ts', side: 'theirs' },
    ],
  });
  assert.match(await screen.frame(), /Pushed 0123456 to feature\./);
});

test('enter offers the choices as a menu, tab reads the text, and an edit left changes nothing', async (t) => {
  const screen = await show(t, linkWith([BLOCKS]), asked(), 80);
  await screen.press('return');
  assert.equal(titleOfDialog(screen), 'src/a.ts');
  await answer(screen, '2');
  assert.match(await screen.frame(), /Both/);
  await screen.press('e');
  await answer(screen, null);
  assert.match(await screen.frame(), /1 of 2 chosen/);
  await screen.press('tab');
  assert.ok(screen.hints().some((hint) => hint.label === 'the list'));
  await screen.press('tab');
  assert.ok(screen.hints().some((hint) => hint.label === 'read'));
});

test('a file that cannot be resolved says so, with what is left out', async (t) => {
  const screen = await show(t, linkWith([STUCK], 4));
  const frame = await screen.frame();
  for (const part of [/use an agent/, /A binary file/, /Not every conflict of this file is shown\./, /Conflicting files not shown: 4\./, /Not every conflict can be resolved here/]) assert.match(frame, part);
  assert.ok(!screen.hints().some((hint) => hint.label === 'commit and push' || hint.label === 'choose'));
});

test('s asks an agent, with the files that were read', async (t) => {
  const of = asked({ forge: 'gitlab', project: 'gitlab.example.com group/project', ref: { projectId: 'p1', folder: '/work/repo', remote: 'up' } });
  const screen = await show(t, linkWith([BLOCKS]), of);
  await screen.press('s');
  const place = screen.place();
  assert.equal(place.viewId, 'sessions.new');
  const opened = place.target.focusOn ?? {};
  assert.equal(opened['planFile'], 'gitlab-mrs');
  assert.equal(opened['planText'], `group/project!${of.number}`);
  assert.match(opened['prompt'] ?? '', /- src\/a\.ts/);
});

test('no conflict, a refusal, and a read that fails are said, and r reads again', async (t) => {
  const none = await show(t, linkWith([]));
  assert.match(await none.frame(), /Git merges this branch into main with no conflict\./);
  const link = createFakeLink({ 'get-pull-conflicts': { error: 'Git 2.38 is needed' } });
  const refused = await show(t, link);
  assert.match(await refused.frame(), /Git 2\.38 is needed/);
  await refused.press('s');
  assert.doesNotMatch(refused.place().target.focusOn?.['prompt'] ?? '', /Files in conflict/);
  await refused.press('r');
  assert.equal(link.callsOf('get-pull-conflicts').length, 2);
  const failing = createFakeLink({
    'get-pull-conflicts': () => {
      throw new Error('gone');
    },
  });
  const failed = await show(t, failing);
  assert.match(await failed.frame(), /Error: gone/);
});

test('what was chosen is kept for the same head, and a push that says nothing or throws is said', async (t) => {
  const link = linkWith([SIDES], 0, { computer: { 'resolve-pull-conflicts': null } });
  const of = asked();
  const first = await show(t, link, of);
  await first.press('t');
  const again = await show(t, link, of);
  assert.match(await again.frame(), /1 of 1 chosen/);
  assert.equal(link.callsOf('get-pull-conflicts').length, 1);
  await again.press('c');
  await answer(again, true);
  assert.match(await again.frame(), /No answer from Axiboard\./);
  link.answer('resolve-pull-conflicts', () => {
    throw new Error('push failed');
  });
  await again.press('c');
  await answer(again, true);
  assert.match(await again.frame(), /push failed/);
  const moved = await show(t, link, { ...of, head: 'c'.repeat(40) });
  assert.match(await moved.frame(), /0 of 1 chosen/);
});

test('a text typed is gone on with, and no second push starts while one is on its way', async (t) => {
  const release: ((answer: unknown) => void)[] = [];
  const link = linkWith([BLOCKS], 0, { computer: { 'resolve-pull-conflicts': () => new Promise((done) => release.push(done)) } });
  const of = asked();
  const first = await show(t, link, of);
  await first.press('e');
  await answer(first, 'mine');
  await first.press('e');
  assert.equal(first.hosts.dialogs.asked.get()[0]?.kind, 'prompt');
  await first.run(() => {
    const [again] = first.hosts.dialogs.asked.get();
    assert.ok(again?.kind === 'prompt');
    assert.equal(again.initial, 'mine');
    again.answer(null);
  });
  await first.press('down', 'b', 'c');
  await answer(first, true);
  assert.match(await first.frame(), /Committing and pushing…/);
  const second = await show(t, link, of);
  assert.match(await second.frame(), /Committing and pushing…/);
  assert.ok(!second.hints().some((hint) => hint.label === 'commit and push'));
  await second.run(() => release[0]?.({ ok: true, branch: 'feature', commit: '0123456789' }));
  assert.match(await second.frame(), /Pushed 0123456 to feature\./);
  assert.equal(link.callsOf('resolve-pull-conflicts').length, 1);
});

test('a file that is not UTF-8 takes no typed text', async (t) => {
  const screen = await show(t, linkWith([PLAIN]));
  assert.ok(screen.hints().some((hint) => hint.label === 'both'));
  assert.ok(!screen.hints().some((hint) => hint.label === 'edit'));
});
