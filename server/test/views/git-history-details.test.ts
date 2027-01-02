// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An open commit of the History: its parents, message, files and code review, and the authors' pictures.
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { isRecord } from '@axiboard/shared/is-record';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { hashOf, keys, open, type Opened } from './git-fixtures';
import { answers, choose, DETAIL, down, MERGE, ROOT, settingsOf, STASH, view, written } from './git-history-fixtures';
import { answer, notice, titleOfDialog } from './screen';

test('parents and children are followed from an open commit', async () => {
  const opened = await view();
  await keys(opened, ...down(MERGE), 'return');
  const opens = (): unknown => opened.link.callsOf('get-git-graph-commit-detail').at(-1)?.[2];
  await keys(opened, 'p');
  assert.equal(opens(), hashOf('main'));
  await keys(opened, 'shift+p', 'n', 'shift+n');
  await opened.click(hashOf('feat').slice(0, 10));
  assert.equal(opens(), hashOf('feat'));
  await opened.destroy();
});

test('a root commit has no parent to follow, and an octopus merge asks which', async () => {
  const root = await view({ 'get-git-graph-commit-detail': { ...DETAIL, commit: { ...DETAIL.commit, hash: hashOf('root'), parents: [] } } });
  await keys(root, ...down(ROOT), 'return', 'p', 'shift+p');
  assert.equal(root.link.callsOf('get-git-graph-commit-detail').length, 1);
  await root.destroy();
  const many = await view({ 'get-git-graph-commit-detail': { ...DETAIL, commit: { ...DETAIL.commit, parents: ['a', 'b', 'c'].map(hashOf) } } });
  await keys(many, ...down(MERGE), 'return', 'shift+p');
  assert.equal(titleOfDialog(many), 'Parents');
  await answer(many, hashOf('c'));
  await many.see();
  assert.equal(many.link.callsOf('get-git-graph-commit-detail').at(-1)?.[2], hashOf('c'));
  await keys(many, 'shift+p');
  await answer(many, null);
  assert.equal(many.link.callsOf('get-git-graph-commit-detail').length, 2);
  await many.destroy();
});

test('a long message is cut over the files, and shown whole', async () => {
  const body = Array.from({ length: 12 }, (_, at) => `line ${at + 1}`).join('\n');
  const opened = await view({ 'get-git-graph-commit-detail': { ...DETAIL, commit: { ...DETAIL.commit, body } } });
  const cut = await keys(opened, ...down(MERGE), 'return');
  assert.match(cut, /m shows the whole message/);
  assert.doesNotMatch(cut, /line 12/);
  const whole = await keys(opened, 'm');
  assert.match(whole, /line 12/);
  assert.doesNotMatch(whole, /a\.ts/);
  assert.match(await keys(opened, 'escape'), /a\.ts/);
  assert.match(await keys(opened, 'm', 'm'), /a\.ts/);
  await opened.destroy();
  const plain = await view({ 'get-git-graph-global-preferences': { preferences: { markdownRendering: false } } });
  assert.match(await keys(plain, ...down(MERGE), 'return'), /Why \*\*it\*\* was done/);
  await plain.destroy();
});

test('the files are a tree that folds, or a list', async () => {
  const opened = await view();
  await keys(opened, ...down(MERGE), 'return');
  assert.match(await opened.see(), /▾ src/);
  assert.match(await keys(opened, 'k', 'return'), /▸ src/);
  assert.match(await keys(opened, 'return'), /▾ src/);
  const list = await keys(opened, 't');
  assert.match(list, /src\/gone\.ts/);
  assert.doesNotMatch(list, /▾ src/);
  assert.match(await keys(opened, 't'), /▾ src/);
  await opened.destroy();
});

test("a file's menu shows it against the working file, opens it, and copies its paths", async () => {
  const opened = await view();
  await keys(opened, ...down(MERGE), 'return', '.');
  assert.equal(titleOfDialog(opened), 'src/a.ts');
  await choose(opened, 'Diff with Working File');
  assert.equal(opened.link.callsOf('get-git-graph-file-diff-between').at(-1)?.[3], null);
  await keys(opened, 'left', '.');
  await choose(opened, 'Copy Absolute');
  await keys(opened, '.');
  await choose(opened, 'Copy Relative');
  await keys(opened, '.');
  await choose(opened, 'View File at this Revision');
  assert.match(await opened.see(), /whole text/);
  await keys(opened, 'left', '.');
  await choose(opened, 'View Diff');
  await keys(opened, 'left', '.');
  await answer(opened, null);
  await keys(opened, '.');
  await choose(opened, 'Open File');
  assert.equal(opened.place().viewId, 'files.editor');
  assert.deepEqual(opened.place().target.focusOn, { path: 'src/a.ts' });
  await opened.destroy();
});

test("a deleted file is not opened; a folder's row has no menu; an older engine shows no whole file", async () => {
  const opened = await view({}, { missing: ['get-git-graph-file-at-revision'] });
  await keys(opened, ...down(MERGE), 'return', 'down', '.');
  const menu = await opened.see();
  assert.doesNotMatch(menu, /Open File|View File at this Revision/);
  await answer(opened, null);
  await keys(opened, 'k', 'k', '.', 'space');
  assert.equal(titleOfDialog(opened), undefined);
  await opened.rightClick('▾ src');
  assert.equal(titleOfDialog(opened), undefined);
  await opened.rightClick('M a.ts');
  assert.equal(titleOfDialog(opened), 'src/a.ts');
  await opened.destroy();
});

test('a file is reset to its commit after a yes, and not without', async () => {
  const opened = await view();
  await keys(opened, ...down(MERGE), 'return', '.');
  await choose(opened, 'Reset File to this Revision');
  assert.equal(titleOfDialog(opened), 'Reset File to this Revision');
  await answer(opened, false);
  assert.equal(opened.link.callsOf('run-git-graph-action').length, 0);
  await keys(opened, '.');
  await choose(opened, 'Reset File to this Revision');
  await answer(opened, true);
  await opened.see();
  assert.deepEqual(opened.link.callsOf('run-git-graph-action')[0]?.slice(2), ['resetFileToRevision', { commit: hashOf('merge'), relPath: 'src/a.ts' }]);
  await opened.destroy();
});

test('a reset that is refused says why', async () => {
  const opened = await view({ 'run-git-graph-action': { error: 'locked' } });
  await keys(opened, ...down(MERGE), 'return', '.');
  await choose(opened, 'Reset File to this Revision');
  await answer(opened, true);
  await opened.see();
  assert.match(notice(opened) ?? '', /locked/);
  await opened.destroy();
});

/** The files reviewed, as last written for the merge commit. */
function reviews(opened: Opened): unknown {
  const patch = written(opened).at(-1);
  assert.ok(isRecord(patch) && isRecord(patch['codeReview']));
  const review = patch['codeReview'][hashOf('merge')];
  assert.ok(isRecord(review));
  return review['reviewedPaths'];
}

test('a code review marks the files seen, and ends', async () => {
  const opened = await view();
  await keys(opened, ...down(MERGE), 'return');
  assert.match(await keys(opened, 'shift+r'), /Code review: 0 of 2 reviewed/);
  assert.match(await opened.see(), /• a\.ts/);
  assert.match(await keys(opened, 'space'), /1 of 2 reviewed/);
  assert.deepEqual(reviews(opened), ['src/a.ts']);
  assert.match(await keys(opened, 'space'), /0 of 2 reviewed/);
  assert.match(await keys(opened, 'return'), /1 of 2 reviewed/);
  assert.match(await opened.see(), /◉/);
  await keys(opened, 'left', 'down', '.');
  await choose(opened, 'Mark as Reviewed');
  assert.match(await opened.see(), /2 of 2 reviewed/);
  await keys(opened, '.');
  await choose(opened, 'Mark as Not Reviewed');
  assert.match(await opened.see(), /1 of 2 reviewed/);
  assert.match(await keys(opened, 'o'), /2 of 2 reviewed/);
  const ended = await keys(opened, 'left', 'o', 'shift+r');
  assert.doesNotMatch(ended, /Code review/);
  await opened.destroy();
});

test('a review that was under way is read, whatever it holds', async () => {
  // A repository's file may hold anything where the review goes.
  const saved: RepoConfig = {};
  Reflect.set(saved, 'codeReview', { [hashOf('merge')]: { reviewedPaths: ['src/a.ts', 7], startedAt: 5 }, other: { reviewedPaths: 'none' } });
  const opened = await view(settingsOf(saved));
  assert.match(await keys(opened, ...down(MERGE), 'return'), /1 of 2 reviewed/);
  await opened.destroy();
  const odd = await view(settingsOf({ codeReview: { [hashOf('merge')]: { startedAt: 5 } } }));
  assert.match(await keys(odd, ...down(MERGE), 'return'), /0 of 2 reviewed/);
  await odd.destroy();
});

test('a review that cannot be saved says so', async () => {
  const opened = await view({ 'set-git-graph-repo-config': { error: 'read only' } });
  await keys(opened, ...down(MERGE), 'return', 'shift+r');
  await opened.see();
  assert.match(notice(opened) ?? '', /read only/);
  await opened.destroy();
});

test("authors' pictures are initials where the terminal draws no image, and nothing is asked", async () => {
  const opened = await view({ 'get-git-graph-global-preferences': { preferences: { fetchAvatars: true } }, 'get-git-graph-avatar-url': { ok: true, url: null } });
  assert.match(await opened.see(), /A +Ann/);
  assert.match(await keys(opened, ...down(MERGE), 'return'), /A +Ann <ann@example\.com>/);
  assert.equal(opened.link.callsOf('get-git-graph-avatar-url').length, 0);
  await opened.destroy();
});

test('"Clear Avatar Cache" in the palette clears the computer and says so', async () => {
  const opened = await view({ 'clear-git-graph-avatar-cache': { ok: true } });
  const command = opened.hosts.stores.commands.offered
    .get()
    .flat()
    .find((one) => one.label === 'Clear Avatar Cache');
  assert.ok(command);
  await opened.run(async () => {
    command.run();
    await sleep(20);
  });
  assert.equal(notice(opened), 'Avatar cache cleared');
  opened.link.answer('clear-git-graph-avatar-cache', { error: 'busy' });
  await opened.run(async () => {
    command.run();
    await sleep(20);
  });
  assert.match(notice(opened) ?? '', /busy/);
  assert.equal(opened.link.callsOf('clear-git-graph-avatar-cache').length, 2);
  await opened.destroy();
});

test('a commit on a stash row has no picture, and merge commits can be left bright', async () => {
  const opened = await view(settingsOf({ muteMergeCommits: false, muteNonAncestors: true, fetchAvatars: true }));
  await keys(opened, ...down(STASH));
  assert.match(await opened.see(), /\(stash@\{0\}\)/);
  await opened.destroy();
});

test('code in a message is shown without its marks', async () => {
  const opened = await view({ 'get-git-graph-commit-detail': { ...DETAIL, commit: { ...DETAIL.commit, body: 'Run `npm ci` first' } } });
  await keys(opened, ...down(MERGE), 'return');
  assert.match(await opened.see(), /Run npm ci first/);
  await opened.destroy();
});

test('stepping from diff to diff marks each file of a review as seen', async () => {
  const opened = await view();
  await keys(opened, ...down(MERGE), 'return', 'shift+r', 'return');
  assert.match(await opened.see(), /1 of 2 reviewed/);
  assert.match(await keys(opened, 'f'), /2 of 2 reviewed/);
  assert.deepEqual(reviews(opened), ['src/a.ts', 'src/gone.ts']);
  await opened.destroy();
});

test('a review is not started over one that is not read yet', async () => {
  const opened = await view();
  opened.link.answer('get-git-graph-repo-config', () => new Promise(() => {}));
  await keys(opened, ...down(MERGE), 'return', 'shift+r');
  assert.match(notice(opened) ?? '', /not read yet/);
  assert.equal(written(opened).length, 0);
  await opened.destroy();
});

test("an entry of a file's menu that the preferences hide is not offered", async () => {
  const hidden = { preferences: { contextMenuActionsVisibility: { commitDetailsViewFile: { openFile: false, resetFileToRevision: false } } } };
  const opened = await view({ 'get-git-graph-global-preferences': hidden });
  await keys(opened, ...down(MERGE), 'return', '.');
  const menu = await opened.see();
  assert.match(menu, /View Diff/);
  assert.doesNotMatch(menu, /Open File|Reset File/);
  await opened.destroy();
});

/** The address the words on screen lead to, if they are a link. */
function addressOf(opened: Opened, screen: string, words: string): string | null {
  const lines = screen.split('\n');
  const row = lines.findIndex((line) => line.includes(words));
  assert.ok(row >= 0);
  return opened.setup.renderer.getLinkAt(String(lines[row]).indexOf(words), row);
}

test("a web address in a commit's message is a link, with Markdown and without", async () => {
  const detail = { ...DETAIL, commit: { ...DETAIL.commit, body: 'See https://example.com/why for it' } };
  for (const markdownRendering of [true, false]) {
    const opened = await view({ 'get-git-graph-commit-detail': detail, 'get-git-graph-global-preferences': { preferences: { markdownRendering } } });
    const screen = await keys(opened, ...down(MERGE), 'return', 'm');
    assert.equal(addressOf(opened, screen, 'https://example.com/why'), 'https://example.com/why');
    assert.equal(addressOf(opened, screen, 'for it'), null);
    await opened.destroy();
  }
});

test("a web address in a commit's subject is a link too, and an issue's pattern does not cut it", async () => {
  const detail = { ...DETAIL, commit: { ...DETAIL.commit, subject: 'see https://example.com/issues#12 for #7' } };
  const opened = await view({ 'get-git-graph-commit-detail': detail, 'get-git-graph-repo-config': { config: { issueLinking: { regex: '#(\\d+)', url: 'https://example.com/n/$1' } } } });
  const screen = await keys(opened, ...down(MERGE), 'return');
  assert.equal(addressOf(opened, screen, 'https://example.com/issues#12'), 'https://example.com/issues#12');
  assert.equal(addressOf(opened, screen, '#7'), 'https://example.com/n/7');
  await opened.destroy();
});

test('on a small screen a long message leaves rows for the files', async () => {
  const body = Array.from({ length: 30 }, (_, at) => `a line of the message, number ${at + 1}`).join('\n');
  const opened = await open('git.graph', answers({ 'get-git-graph-commit-detail': { ...DETAIL, commit: { ...DETAIL.commit, body } } }), { width: 80, height: 14 });
  assert.match(await keys(opened, ...down(MERGE), 'return'), /M a\.ts/);
  await opened.destroy();
});
