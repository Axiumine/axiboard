// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New project as a form: its folders with what each asks, what Create will make beside them, and what is sent.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { useStore } from '../../../src/ui/store';
import { unsavedOf } from '../../../src/ui/unsaved';
import { VIEWS } from '../../../src/views/projects/index';
import { addFolder, changeFolder, createProblem, createSpec, EMPTY, folderLine, previewLines } from '../../../src/views/projects/new-model';
import { findInside } from '../../../src/views/projects/new-reads';
import { NewProjectView } from '../../../src/views/projects/new-view';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../../support/render-view';
import { show, type Shown } from '../../support/work';
import { viewIn, wait } from '../support/pick';

const NEW = [viewIn(VIEWS, 'projects.new')];

const answers: Answers = {
  'get-projects-root': '/srv/Axiboard',
  'list-templates': {
    templates: [
      { kind: 'web', name: 'Web', description: 'A site' },
      { kind: 'bare', name: 'Bare' },
    ],
  },
  'list-folders': (path?: string) => ({ path: path ?? '/code', parent: null, folders: [] }),
  'get-folder-git-status': (path: string) => (path === '/code/plain' ? { git: false } : { git: true, branch: 'main' }),
  'list-folder-env-files': { files: ['.env', '.env.local'], defaults: ['.env'] },
  'find-folder-repositories': {
    repos: [
      { path: '/code', rel: '.' },
      { path: '/code/core', rel: 'core', kind: 'submodule' },
      { path: '/code/other', rel: 'other' },
    ],
    limited: true,
  },
  'create-project': { project: { id: 'n1' }, errors: ['no worktree'] },
  'import-project-icon': { ok: true },
};

const open = (more: Answers = {}, link: FakeLinkOptions = {}, width = 140): Promise<Shown> => show(NEW, {}, { ...answers, ...more }, { width, height: 50, link });

async function openRow(screen: Shown, text: string): Promise<void> {
  await screen.press('home');
  if (text !== 'Name') await screen.click(text);
  await screen.press('return');
}

async function addPicked(screen: Shown, choice = 'here'): Promise<void> {
  await openRow(screen, 'Add a folder…');
  await screen.answer(choice);
  await screen.run(() => wait(20));
}

/** A form with its name and the folder /code added. */
async function named(screen: Shown, name: string): Promise<void> {
  await openRow(screen, 'Name');
  await screen.answer(name);
  await addPicked(screen);
}

async function asWorktree(screen: Shown): Promise<void> {
  await named(screen, ' Shop ');
  await openRow(screen, 'code');
  await screen.answer('worktree');
}

test('the form asks for a name, and how to work in each repository', async () => {
  const screen = await open();
  assert.match(await screen.frame(), /Name[\s\S]*Website redesign[\s\S]*Works in[\s\S]*None yet[\s\S]*Create project[\s\S]*Give the project a name\./);
  await screen.press('ctrl+s');
  assert.equal(screen.noticed(), 'Give the project a name.');
  await named(screen, ' Shop ');
  assert.match(await screen.frame(), /on main · code · choose how to work in it[\s\S]*The search stopped early[\s\S]*Repositories inside \(2 of 2\)[\s\S]*\[x] core\s+submodule[\s\S]*\[x] other/);
  await screen.press('ctrl+s');
  assert.equal(screen.noticed(), 'Choose how to work in each repository first.');
  await openRow(screen, 'code');
  assert.deepEqual(screen.offered(), ['in-place', 'worktree', 'remove']);
  await screen.answer(null);
  await screen.destroy();
});

test('a worktree copies the env files ticked, and the preview shows what Create makes', async () => {
  const screen = await open();
  await asWorktree(screen);
  assert.match(await screen.frame(), /worktree · repos\/code · shop[\s\S]*Environment files[\s\S]*\[x] \.env[\s\S]*\[ ] \.env\.local/);
  assert.match(await screen.frame(), /srv\/Axiboard\/shop\/[\s\S]*repos\/[\s\S]*⎇ code · branch shop[\s\S]*copied in: \.env[\s\S]*⎇ core · branch shop/);
  await openRow(screen, '[ ] .env.local');
  assert.match(await screen.frame(), /\[x] \.env\.local/);
  await screen.press('n');
  assert.match(await screen.frame(), /Environment files \(0 of 2\)[\s\S]*\[ ] \.env[\s\S]*\[ ] \.env\.local/);
  await screen.press('a');
  assert.match(await screen.frame(), /\[x] \.env[\s\S]*\[x] \.env\.local/);
  await openRow(screen, 'Worktree branch');
  await screen.answer('same');
  await screen.answer(' feat ');
  assert.match(await screen.frame(), /Worktrees use feat/);
  await openRow(screen, 'Worktree branch');
  await screen.answer(null);
  // Asked again once each names its own.
  await openRow(screen, 'Worktree branch');
  await screen.answer('own');
  await openRow(screen, 'Worktree branch');
  await screen.answer(null);
  await screen.destroy();
});

/** Every choice of the form, each made once. */
async function choose(screen: Shown, icon: string): Promise<void> {
  await openRow(screen, '[x] .env');
  await openRow(screen, '[x] other');
  await screen.press('n', 'a');
  await openRow(screen, '[x] other');
  await openRow(screen, 'Worktree branch');
  await screen.answer('own');
  await openRow(screen, '⎇ Branch');
  await screen.answer('fix');
  await openRow(screen, 'Template');
  await screen.answer('web');
  await openRow(screen, 'Template');
  await screen.answer(null);
  await openRow(screen, 'Icon');
  await screen.answer('a.txt');
  assert.equal(screen.noticed(), 'Choose a PNG, JPEG, GIF or WebP image.');
  await openRow(screen, 'Icon');
  await screen.answer('a.SVG');
  assert.equal(screen.noticed(), 'An SVG picture has to be drawn, which a server cannot do: choose a PNG, JPEG, GIF or WebP image.');
  await openRow(screen, 'Icon');
  await screen.answer(null);
  await openRow(screen, 'Icon');
  await screen.answer('');
  await openRow(screen, 'Icon');
  await screen.answer(icon);
}

test('a project is made with its folders, branches, template and icon', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-new-'));
  const icon = join(folder, 'icon.png');
  await writeFile(icon, 'png');
  const screen = await open();
  await asWorktree(screen);
  await openRow(screen, '[ ] .env.local');
  await choose(screen, icon);
  // Leaving now would lose what was written.
  await screen.run(() => screen.hosts.navigation.navigation.open('sessions.projects', {}));
  assert.match(screen.asked(), /Leave without saving\?[\s\S]*the new project/);
  await screen.answer(false);
  await screen.press('ctrl+s');
  await screen.run(() => wait(50));
  const made = (path: string, copyEnv: string[]) => ({ path, mode: 'worktree', branch: 'fix', copyEnv });
  assert.deepEqual(screen.link.callsOf('create-project'), [[{ name: 'Shop', folders: [made('/code', ['.env.local']), made('/code/core', [])], sharedBranch: false, branchName: '', template: 'web' }]]);
  assert.deepEqual(screen.link.callsOf('import-project-icon'), [['n1', 'icon.png', Buffer.from('png').toString('base64')]]);
  assert.match(screen.noticed(), /some worktrees could not be made: no worktree/);
  assert.deepEqual([screen.place().viewId, screen.place().target], ['overview.main', { projectId: 'n1' }]);
  await screen.destroy();
  await rm(folder, { recursive: true, force: true });
});

test('a plain folder is used in place, a folder is taken out, and a folder is added once', async () => {
  const fails = () => Promise.reject(new Error('x'));
  const screen = await open({ 'find-folder-repositories': fails, 'get-folder-git-status': fails, 'list-folder-env-files': fails, 'create-project': { error: 'taken' } });
  await openRow(screen, 'Name');
  await screen.answer(null);
  await openRow(screen, 'Name');
  await screen.answer('Docs');
  await addPicked(screen, 't:/code/plain');
  assert.match(await screen.frame(), /as it is · code\/plain[\s\S]*Could not look for repositories[\s\S]*Also works in place[\s\S]*code\/plain/);
  // A note is only said: the cursor passes over it, and a click on it does nothing.
  await screen.press('home');
  await screen.click('Could not look');
  assert.equal(screen.asked(), '');
  await addPicked(screen, 't:/code/plain');
  await openRow(screen, 'Add a folder…');
  // The walk starts beside the folder added last.
  assert.deepEqual(screen.link.callsOf('list-folders').at(-1), ['/code']);
  await screen.answer(null);
  await openRow(screen, 'plain');
  assert.deepEqual(screen.offered(), ['remove']);
  await screen.answer(null);
  await screen.press('ctrl+s');
  await screen.run(() => wait(20));
  assert.equal(screen.noticed(), 'taken');
  await openRow(screen, 'plain');
  await screen.answer('remove');
  assert.match(await screen.frame(), /None yet/);
  await screen.destroy();
});

test('an engine that cannot say leaves both ways open; no templates is said, and a failure with no words', async () => {
  const missing = ['get-folder-git-status', 'list-folder-env-files', 'find-folder-repositories', 'get-projects-root'] as const;
  const screen = await open({ 'list-templates': { error: 'No templates folder' }, 'create-project': {} }, { missing });
  assert.match(await screen.frame(), /Templates could not be read: No templates folder/);
  await openRow(screen, 'Name');
  await screen.answer('Bare');
  await addPicked(screen);
  assert.match(await screen.frame(), /~\/Axiboard\/bare\//);
  await openRow(screen, 'code');
  assert.deepEqual(screen.offered(), ['in-place', 'worktree', 'remove']);
  await screen.answer('in-place');
  await screen.press('ctrl+s');
  await screen.run(() => wait(20));
  assert.equal(screen.noticed(), 'Could not create the project.');
  await screen.destroy();
});

test('where there is room for one side, p shows what Create will make; a project with no folder', async () => {
  const screen = await open({ 'create-project': { project: { id: 'n2' } } }, { missing: ['list-templates'] }, 70);
  assert.doesNotMatch(await screen.frame(), /What you get/);
  await screen.press('p');
  assert.match(await screen.frame(), /What you get[\s\S]*AGENTS\.md · the same brief, for Codex/);
  await screen.press('p');
  await openRow(screen, 'Name');
  await screen.answer('Solo');
  await openRow(screen, 'Create project');
  await screen.run(() => wait(20));
  assert.deepEqual(screen.link.callsOf('create-project'), [[{ name: 'Solo' }]]);
  await screen.destroy();
});

test('on a narrow screen what is still to be done is read whole, and the cursor passes over what only informs', async () => {
  const screen = await open({}, {}, 80);
  // Down from the name: nothing to open says "None yet", so the cursor goes to the row under it.
  await screen.press('down', 'return');
  assert.ok(screen.offered().includes('here'));
  await screen.answer('here');
  await screen.run(() => wait(20));
  await openRow(screen, 'Name');
  await screen.answer('Shop');
  const frame = await screen.frame();
  assert.match(frame, /choose how to work in it/);
  // Under the list, wrapped where it has to: its last words are there.
  assert.match(frame.replaceAll(/│[^\n]*/g, '').replaceAll(/\s+/g, ' '), /Choose how to work in each repository first\./);
  await screen.destroy();
});

test('what Create says of a form whose folders are still asked about', () => {
  const asked = addFolder({ ...EMPTY, name: 'X' }, '/code');
  assert.equal(createProblem(asked), 'Still looking for repositories.');
  assert.equal(addFolder(asked, '/code'), asked);
  const [folder] = asked.folders;
  assert.ok(folder);
  assert.equal(folderLine(folder, undefined), 'code · checking…');
  const answered = changeFolder(asked, '/code', () => ({ git: { git: true } }));
  assert.equal(folderLine(answered.folders[0] ?? folder, undefined), 'code');
  assert.equal(previewLines(answered, '/srv/Axiboard').includes('Also works in place'), false);
  assert.deepEqual(createSpec({ ...EMPTY, name: ' Y ' }), { name: 'Y' });
  const used = changeFolder(asked, '/code', () => ({ git: { git: true, branch: 'main' }, mode: 'in-place' }));
  // One folder of two takes the change.
  const two = changeFolder(addFolder(asked, '/other'), '/code', () => ({ mode: 'in-place' }));
  assert.deepEqual(
    two.folders.map((one) => one.mode),
    ['in-place', null],
  );
  assert.equal(folderLine(used.folders[0] ?? folder, undefined), 'as it is · on main · code');
});

test('the repositories inside a folder are all ticked, and what could not be told is said', async () => {
  const repos = [{ path: '/code/a', rel: 'a' }];
  const found = createFakeLink({ 'find-folder-repositories': { repos } });
  assert.deepEqual(await findInside(found, '/code'), { scanning: false, found: repos, foundSelected: new Set(['/code/a']), note: '' });
});

test('while a folder is searched and while the project is made, it says so and does not do it twice', async () => {
  const never = () => new Promise(() => undefined);
  const searching = await open({ 'find-folder-repositories': never, 'get-folder-git-status': { git: false } });
  await openRow(searching, 'Name');
  await searching.answer('Slow');
  await addPicked(searching);
  assert.match(await searching.frame(), /Looking for repositories inside…[\s\S]*Still looking for repositories\./);
  await searching.destroy();
  for (const [mode, doing] of [
    ['in-place', 'Creating…'],
    ['worktree', 'Creating worktrees…'],
  ] as const) {
    const screen = await open({ 'create-project': never });
    await openRow(screen, 'Name');
    await screen.answer('Slow');
    await addPicked(screen);
    await openRow(screen, 'code');
    await screen.answer(mode);
    await screen.press('ctrl+s', 'ctrl+s');
    assert.ok((await screen.frame()).includes(doing), doing);
    assert.equal(screen.link.callsOf('create-project').length, 1);
    // Quitting would cut it short, so that still asks; leaving does not.
    assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the new project, still being made']);
    assert.deepEqual(unsavedOf(screen.hosts.unsaved, true), []);
    await screen.destroy();
  }
});

test('a folder the computer has not answered of can only be taken out', async () => {
  const screen = await open({ 'get-folder-git-status': () => new Promise(() => undefined) });
  await openRow(screen, 'Name');
  await screen.answer('Slow');
  await addPicked(screen);
  await openRow(screen, 'code');
  assert.deepEqual(screen.offered(), ['remove']);
  await screen.answer(null);
  await screen.destroy();
});

/** The form only while it is the place on screen, as the shell draws it. */
function OnPlace({ hosts }: Readonly<{ hosts: Hosts }>): ReactNode {
  const { top } = useStore(hosts.navigation.places);
  return top.viewId === 'projects.new' ? <NewProjectView target={{}} focused /> : <text>elsewhere</text>;
}

const answerTop = (screen: Rendered, value: string | boolean): Promise<void> =>
  screen.run(() => {
    const one = screen.hosts.dialogs.asked.get()[0];
    if (one?.kind === 'confirm') one.answer(value === true);
    else one?.answer(String(value));
  });

test('a form left while its project is made takes the user nowhere once it is', async () => {
  for (const [errors, said, warnings] of [
    [[], 'Project Late created.', []],
    [['no \u001b[31mworktree'], 'Project created, but some worktrees could not be made: no worktree. Attach them again from the project settings.', []],
    [[], 'Project created. a: its hook failed', ['a: its \u001b[31mhook failed']],
    [['b: no'], 'Project created, but some worktrees could not be made: b: no. Attach them again from the project settings. a: hook', ['a: hook']],
  ] as const) {
    let made!: (answer: unknown) => void;
    const created = (): Promise<unknown> =>
      new Promise((resolve) => {
        made = resolve;
      });
    const hosts = createHosts(createFakeLink({ ...answers, 'create-project': created }), 'projects.new', {});
    const screen = await renderInShell(<OnPlace hosts={hosts} />, hosts, { width: 140, height: 50 });
    await screen.press('home', 'return');
    await answerTop(screen, 'Late');
    await screen.press('ctrl+s');
    // Leaving loses nothing while it is being made: no question, and it says what goes on.
    await screen.run(() => hosts.navigation.navigation.open('sessions.projects', {}));
    assert.equal(hosts.dialogs.asked.get().length, 0);
    assert.equal(hosts.dialogs.notice.get()?.text, 'The new project is still being made: it goes on. It will be in Projects, its folder under srv/Axiboard.');
    assert.deepEqual(unsavedOf(hosts.unsaved), []);
    await screen.run(async () => {
      made({ project: { id: 'n3' }, errors, warnings });
      await wait(20);
    });
    assert.equal(hosts.dialogs.notice.get()?.text, said);
    assert.equal(screen.place().viewId, 'sessions.projects');
    await screen.destroy();
  }
});
