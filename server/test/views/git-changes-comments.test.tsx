// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Comments in the Uncommitted Changes: from the list, the diff and the lines picked to stage; over the diff of a file
// that has some; and the ones of projects that are gone, taken away.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { HostContext } from '../../src/ui/host';
import { ChangesView } from '../../src/views/git/changes-view';
import { storeOf } from '../../src/views/git/comments-data';
import { askComment } from '../../src/views/git/scope';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { change, keys, open, repository, type Opened } from './git-fixtures';
import { answers, keep, kept, keptIn, REPO } from './git-comments-fixtures';
import { answer, titleOfDialog } from './screen';

let projects = 0;

const project = (): string => `changes${++projects}`;

const view = (id: string, extra: Parameters<typeof answers>[0] = {}): Promise<Opened> => open('git.changes', answers(extra), { target: { projectId: id }, width: 140 });

/** The rows: repository, Staged, src/a.ts, Changes, src/b.ts, new.txt. */
const toFile = ['down', 'down', 'down', 'down'];

test('c in the diff of a file comments its lines, and the diff shows the comment over it', async () => {
  const id = project();
  const opened = await view(id);
  await keys(opened, ...toFile, 'right');
  assert.match(await keys(opened, 'c'), /src\/b\.ts · Unstaged · comments on lines/);
  await keys(opened, 'down', 'return');
  await opened.type('from the diff');
  await keys(opened, 'ctrl+s');
  assert.equal(keptIn(id)[0]?.text, 'from the diff');
  const diff = await keys(opened, 'escape');
  assert.match(diff, /▎ Line 1: from the diff/);
  assert.match(diff, /Comments \(1\)/);
  await keys(opened, 'n');
  assert.deepEqual(opened.place(), { viewId: 'git.comments', target: { projectId: id, folder: REPO, focusOn: { from: '' } } });
  await opened.destroy();
});

test('left goes from the lines to the list, n from the list to the comments, and the menu of a file comments it', async () => {
  const id = project();
  keep(id, kept('a'));
  const opened = await view(id);
  await keys(opened, ...toFile, 'right', 'c', 'n');
  assert.equal(opened.place().viewId, 'git.comments');
  await keys(opened, 'left', 'n');
  await keys(opened, '.');
  await opened.type('Comment on lines');
  assert.match(await keys(opened, 'return'), /comments on lines/);
  await opened.destroy();
});

test('the lines picked to stage are commented with m or from their menu', async () => {
  const id = project();
  const opened = await view(id);
  await keys(opened, ...toFile, 'l');
  // From the header of the diff to "-two".
  await keys(opened, 'down', 'down', 'down', 'down', 'down', 'm');
  assert.match(await opened.see(), /Comment on removed line 2/);
  await keys(opened, 'escape');
  await keys(opened, 'escape', 'left', 'right', 'l');
  await keys(opened, 'down', 'down', 'down', 'down', 'down', '.');
  await answer(opened, 'comment');
  assert.match(await opened.see(), /Comment on removed line 2/);
  await opened.destroy();
});

test('lines of two hunks take no comment, and no line gives no entry', async () => {
  const id = project();
  const opened = await view(id);
  // On the header of the first hunk, where no line is.
  await keys(opened, ...toFile, 'l');
  await keys(opened, 'down', 'down', 'down', '.');
  assert.equal(titleOfDialog(opened), 'Lines');
  await opened.run(() => {
    const [asked] = opened.hosts.dialogs.asked.get();
    assert.ok(asked?.kind === 'pick');
    assert.ok(!asked.choices.some((choice) => choice.id === 'comment'));
    asked.answer(null);
  });
  // "-two" of the first hunk and "+eleven" of the second.
  await keys(opened, 'down', 'down', 'space', 'down', 'down', 'down', 'down', 'down', 'space', 'm', '.');
  await opened.run(() => {
    const [asked] = opened.hosts.dialogs.asked.get();
    assert.ok(asked?.kind === 'pick');
    const entry = asked.choices.find((choice) => choice.id === 'comment');
    assert.deepEqual([entry?.title, entry?.disabled], ['Comment: select in one hunk', true]);
    asked.answer(null);
  });
  assert.doesNotMatch(await opened.see(), /comments on lines/);
  await opened.destroy();
});

test('m does nothing while the diff is read', async () => {
  const opened = await view(project(), { 'get-project-git-diff': () => new Promise(() => {}) });
  await keys(opened, ...toFile, 'l', 'm');
  assert.equal(titleOfDialog(opened), undefined);
  await opened.destroy();
});

test('the comments over a diff are counted past three, those outdated first', async () => {
  const id = project();
  keep(id, kept('a'), kept('b'), kept('c', { new: [1, 1], code: ' one', before: null, after: 'two' }), kept('d', { code: '+GONE' }), kept('e', { draft: 'half' }));
  const opened = await view(id);
  await keys(opened, ...toFile);
  const screen = await opened.see();
  assert.match(screen, /▎ Line 2 · Outdated: words of d[\s\S]*▎ and 2 more/);
  await opened.destroy();
});

test('a comment asked to be shown opens its file on the side it is on, with the cursor on it', async () => {
  const id = project();
  keep(id, kept('a'));
  askComment(id, { repo: REPO, path: 'src/b.ts', where: 'unstaged', id: 'a' });
  const opened = await view(id);
  await opened.see();
  assert.match(await keys(opened, 'e'), /Save Comment/);
  await opened.destroy();
});

test('one on the staged side opens there, and one whose file has no such side opens nothing', async () => {
  const id = project();
  askComment(id, { repo: REPO, path: 'src/a.ts', where: 'staged', id: 'a' });
  const opened = await view(id);
  assert.match(await opened.see(), /src\/a\.ts · Staged · comments on lines/);
  await opened.destroy();
  const none = project();
  askComment(none, { repo: REPO, path: 'gone.ts', where: 'unstaged', id: 'a' });
  const other = await view(none);
  assert.doesNotMatch(await other.see(), /comments on lines/);
  await other.destroy();
});

test('a file in conflict takes no comment, and a repository with none has no comments to count', async () => {
  const conflict = { 'get-project-git-info': { repositories: [repository({ changes: [change('both.ts', 'UU')] })] } };
  const opened = await view(project(), conflict);
  await keys(opened, 'down', 'down', 'right', 'c');
  assert.doesNotMatch(await opened.see(), /comments on lines/);
  assert.ok(!opened.hints().some((hint) => hint.label === 'comment'));
  await opened.destroy();
});

test('the comments of projects that are no more are taken away when the Changes open, once', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'comments-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const id = project();
  storeOf(dataDir, id).store.save(kept('a'));
  storeOf(dataDir, 'gone').store.save(kept('b'));
  storeOf(dataDir, 'there').store.save(kept('c'));
  let asked = 0;
  const link = createFakeLink(
    answers({
      'get-project-tree': () => {
        asked += 1;
        return { projects: [{ id }, { id: 'there' }] };
      },
    }),
  );
  const draw = async (): Promise<void> => {
    const screen = await renderInShell(
      <HostContext.Provider value={{ dataDir, ring: () => undefined }}>
        <ChangesView target={{ projectId: id }} focused />
      </HostContext.Provider>,
      createHosts(link, 'git.changes', { projectId: id }),
      { width: 120, height: 30 },
    );
    await screen.run(() => sleep(30));
    await screen.destroy();
  };
  await draw();
  await draw();
  assert.equal(asked, 1);
  assert.deepEqual(
    [
      storeOf(dataDir, 'gone')
        .disk.keys()
        .sort((a, b) => a.localeCompare(b)),
    ],
    [[`diffComments:${id}`, 'diffComments:there']],
  );
});

test('a list of projects without this one, or a file that cannot be read, takes nothing away', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'comments-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const id = project();
  storeOf(dataDir, id).store.save(kept('a'));
  storeOf(dataDir, 'gone').store.save(kept('b'));
  const taken = join(dataDir, 'taken');
  writeFileSync(taken, '');
  const link = createFakeLink(answers({ 'get-project-tree': { projects: [] } }));
  for (const folder of [dataDir, taken]) {
    const screen = await renderInShell(
      <HostContext.Provider value={{ dataDir: folder, ring: () => undefined }}>
        <ChangesView target={{ projectId: id }} focused />
      </HostContext.Provider>,
      createHosts(link, 'git.changes', { projectId: id }),
      { width: 120, height: 30 },
    );
    await screen.run(() => sleep(30));
    assert.match(await screen.frame(), /Staged Changes/);
    await screen.destroy();
  }
  assert.equal(storeOf(dataDir, 'gone').disk.keys().length, 2);
});
