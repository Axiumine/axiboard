// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-create.tsx, the pure part: the folder names and templates, the option lists, the markup of the form, the
// branch lists, the spec the form submits and what is done after a worktree is made.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-create.coverage-a.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { buildCreateSpec, createBranchLists, createBranchOptions, createBrowsePath, createDialogHtml, createEnvHtml, createRefFor, createRemoteLocalName, createRepos, createStartRepo, wtAfterCreate, wtAttr, wtCheckHtml, wtOptionsHtml, wtPreviewTemplate, wtRefFolderName, wtStartPointOptions } from './worktrees-create';
import type { AfterCreateDeps, CreateFormValues, CreateOutcome, WtBranches } from './worktrees-create';
import type { WorktreeRepo } from './worktrees-list';

const repo = (over: Partial<WorktreeRepo> = {}): WorktreeRepo => ({ id: '/code/app/.git', name: 'app', mainPath: '/code/app', worktrees: [], ...over });

const branches = (over: Partial<WtBranches> = {}): WtBranches => ({
  ok: true,
  mainBranch: 'main',
  local: [{ name: 'main' }, { name: 'dev' }],
  remote: [{ name: 'origin/x', remote: 'origin' }],
  checkedOut: { main: '/code/app' },
  ...over,
});

const form = (over: Partial<CreateFormValues> = {}): CreateFormValues => ({
  mode: 'new',
  branch: ' feat ',
  start: 'main',
  existing: 'dev',
  remote: 'origin/x',
  local: ' x ',
  detach: '',
  path: ' /w/feat ',
  attach: true,
  envChecked: [],
  post: false,
  after: 'none',
  ...over,
});

describe('names, templates and options', () => {
  test('a branch becomes a folder name', () => {
    expect(wtRefFolderName('feature/my change!')).toBe('feature-my-change');
    expect(wtRefFolderName('..hidden//')).toBe('hidden');
    expect(wtRefFolderName(undefined)).toBe('');
    expect(wtRefFolderName('a'.repeat(100))).toHaveLength(80);
  });

  test('a template is filled in with the repository, the ref and the project', () => {
    const base = wtPreviewTemplate('$BASE_ROOT/$BASE_NAME.worktrees/$REF_NAME-$INDEX in $PROJECT_ROOT $BASE_PATH', repo({ mainPath: '/code/app.git' }), 'feat/x', '/proj');
    expect(base).toBe('/code/app.worktrees/feat-x-1 in /proj /code/app');
    // No repository, no ref, no project, no template: the plain defaults.
    expect(wtPreviewTemplate('$BASE_ROOT|$BASE_NAME|$REF_NAME|$PROJECT_ROOT', null, '', null)).toBe('/||worktree|');
    expect(wtPreviewTemplate(undefined, undefined, undefined, undefined)).toBe('');
    expect(wtPreviewTemplate('$BASE_NAME', { mainPath: null }, 'a', '')).toBe('');
  });

  test('the options of a select say which is selected and which is disabled, escaped', () => {
    expect(
      wtOptionsHtml(
        [
          ['a"b', 'A <b>'],
          ['c', 'C', true],
        ],
        'c',
      ),
    ).toBe('<option value="a&quot;b"  >A &lt;b&gt;</option><option value="c" selected disabled>C</option>');
    expect(wtAttr(null)).toBe('');
    expect(wtAttr(`<'&">`)).toBe('&lt;&#39;&amp;&quot;&gt;');
  });

  test('the start points are HEAD, then the local and remote branches', () => {
    expect(wtStartPointOptions(branches())).toEqual([
      ['', 'HEAD of the main worktree (main)'],
      ['main', 'main'],
      ['dev', 'dev'],
      ['origin/x', 'origin/x'],
    ]);
    expect(wtStartPointOptions({ mainBranch: null })).toEqual([['', 'HEAD of the main worktree']]);
    expect(wtStartPointOptions(null)).toEqual([['', 'HEAD of the main worktree']]);
    expect(wtStartPointOptions(undefined)).toEqual([['', 'HEAD of the main worktree']]);
  });

  test('a check box line has its help and its state only when it has them', () => {
    expect(wtCheckHtml('a', 'Label')).toBe('<label class="wt-check"><input type="checkbox" id="a" ><span>Label</span></label>');
    expect(wtCheckHtml('b', 'Label', 'help', true)).toContain('id="b" checked><span>Label<span class="wt-check-help">help</span>');
  });
});

describe('the repositories and the form body', () => {
  test('the broken repositories are left out; the start one is the one asked for when usable', () => {
    const ok = repo();
    const broken = repo({ id: 'b', error: 'not a repository' });
    expect(createRepos([ok, broken])).toEqual([ok]);
    expect(createStartRepo(broken, [ok])).toBe(ok);
    expect(createStartRepo(null, [ok])).toBe(ok);
    expect(createStartRepo(undefined, [ok])).toBe(ok);
    const other = repo({ id: 'o', name: 'lib' });
    expect(createStartRepo(other, [ok, other])).toBe(other);
  });

  test('one repository is named in a line; several are a select with the current one chosen', () => {
    const one = createDialogHtml([repo()], repo());
    expect(one).toContain('In <b>app</b>');
    expect(one).not.toContain('id="wt-c-repo"');
    expect(one).not.toContain('wt-c-post');
    expect(one).not.toContain('Also copies');
    expect(one).toContain('<option value="none" selected >Nothing</option>');
    const a = repo();
    const b = repo({ id: 'b', name: 'lib', mainPath: '/home/u/lib' });
    const many = createDialogHtml([a, b], b, {}, '/home/u');
    expect(many).toContain('id="wt-c-repo"');
    expect(many).toContain('<option value="1" selected>lib · ~/lib</option>');
    expect(many).toContain('<option value="0" >app');
  });

  test('the settings add the files to copy, the post-create command and the session to open', () => {
    const html = createDialogHtml([repo()], repo(), { copyPatterns: ['.env', '*.key'], postCreateCmd: 'npm i <x>', startAfterCreate: 'claude' });
    expect(html).toContain('Also copies what matches <span class="mono">.env, *.key</span>.');
    expect(html).toContain('id="wt-c-post" checked');
    expect(html).toContain('<code>npm i &lt;x&gt;</code>');
    expect(html).toContain('<option value="claude" selected >A Claude session</option>');
    expect(createDialogHtml([repo()], repo(), { copyPatterns: [] })).not.toContain('Also copies');
  });
});

describe('the branch lists', () => {
  test('a branch checked out elsewhere is disabled and named; the first free one is chosen', () => {
    const lists = createBranchLists(branches());
    expect(lists.existing).toEqual({
      items: [
        ['main', 'main (in app)', true],
        ['dev', 'dev', false],
      ],
      selected: 'dev',
    });
    expect(lists.remote).toEqual({ items: [['origin/x', 'origin/x']], selected: 'origin/x' });
    expect(lists.start.selected).toBe('');
    expect(lists.detach.items[0]).toEqual(['', 'The HEAD of the main worktree (main)']);
    expect(lists.detach.items[1]).toEqual(['main', 'main']);
  });

  test('every branch checked out, no local ones and no remote ones', () => {
    expect(createBranchLists(branches({ local: [{ name: 'main' }], checkedOut: { main: '/x' } })).existing.selected).toBe('');
    const none = createBranchLists(branches({ local: [], remote: [] }));
    expect(none.existing).toEqual({ items: [['', 'No local branches', true]], selected: '' });
    expect(none.remote).toEqual({ items: [['', 'No remote branches (fetch first)', true]], selected: '' });
  });

  test('the options as markup have the placeholders when a list is empty', () => {
    const full = createBranchOptions(branches());
    expect(full.existing).toContain('<option value="dev" selected >dev</option>');
    expect(full.remote).toContain('origin/x');
    expect(full.start).toContain('HEAD of the main worktree (main)');
    expect(full.detach).toContain('The HEAD of the main worktree (main)');
    const none = createBranchOptions(branches({ local: [], remote: [] }));
    expect(none.existing).toBe('<option value="" disabled selected>No local branches</option>');
    expect(none.remote).toBe('<option value="" disabled selected>No remote branches (fetch first)</option>');
  });

  test('the local name of a remote branch drops the remote', () => {
    expect(createRemoteLocalName(branches(), 'origin/x')).toBe('x');
    expect(createRemoteLocalName(branches(), 'upstream/y')).toBe('');
    expect(createRemoteLocalName(null, 'origin/x')).toBe('');
  });

  test('the local files are a list of check boxes, checked as the defaults say, or nothing', () => {
    expect(createEnvHtml([])).toBe('');
    const html = createEnvHtml(['.env', '.env.<x>'], ['.env']);
    expect(html).toContain('data-env="0" checked');
    expect(html).toContain('data-env="1" ><span class="mono">.env.&lt;x&gt;');
    expect(createEnvHtml(['.env'])).not.toContain('checked');
  });
});

describe('the ref, the folder and the spec', () => {
  test('the ref a folder name comes from depends on the mode', () => {
    expect(createRefFor(form(), null)).toBe('feat');
    expect(createRefFor(form({ mode: 'existing' }), null)).toBe('dev');
    expect(createRefFor(form({ mode: 'remote' }), null)).toBe('x');
    expect(createRefFor(form({ mode: 'remote', local: ' ' }), null)).toBe('origin/x');
    expect(createRefFor(form({ mode: 'detached', detach: 'v1' }), null)).toBe('v1');
    expect(createRefFor(form({ mode: 'detached' }), { mainBranch: 'main' })).toBe('main');
    expect(createRefFor(form({ mode: 'detached' }), { mainBranch: null })).toBe('detached');
    expect(createRefFor(form({ mode: 'detached' }), null)).toBe('detached');
  });

  test('the folder Choose… gives is the parent and the name of the ref, else of the current folder, else worktree', () => {
    expect(createBrowsePath('/media/disk//', 'feat/x', '/old')).toBe('/media/disk/feat-x');
    expect(createBrowsePath('/m', '', '/old/folder')).toBe('/m/folder');
    expect(createBrowsePath('/m', '', '')).toBe('/m/worktree');
  });

  test('a new branch needs a name; the others need what they check out', () => {
    expect(buildCreateSpec('/code/app', form({ branch: '  ' }), [])).toEqual({ error: 'Name the new branch.' });
    expect(buildCreateSpec('/code/app', form({ mode: 'existing', existing: '' }), [])).toEqual({ error: 'Pick a branch.' });
    expect(buildCreateSpec('/code/app', form({ mode: 'remote', remote: '' }), [])).toEqual({ error: 'Pick a remote branch.' });
  });

  test('each mode builds its spec, with the local files that were ticked', () => {
    const files = ['.env', '.env.local'];
    expect(buildCreateSpec('/code/app', form({ envChecked: [1, 5, 0], post: true, after: 'claude' }), files)).toEqual({
      spec: { repoPath: '/code/app', mode: 'new', path: '/w/feat', attach: true, branch: 'feat', startPoint: 'main', copyEnv: ['.env.local', '.env'] },
      runPost: true,
      after: 'claude',
    });
    expect(buildCreateSpec('/code/app', form({ mode: 'existing' }), files)).toMatchObject({ spec: { mode: 'existing', branch: 'dev' } });
    expect(buildCreateSpec('/code/app', form({ mode: 'remote' }), files)).toMatchObject({ spec: { mode: 'remote', remoteBranch: 'origin/x', branch: 'x' } });
    expect(buildCreateSpec('/code/app', form({ mode: 'detached', detach: 'v1', attach: false }), files)).toMatchObject({ spec: { mode: 'detached', startPoint: 'v1', attach: false } });
  });
});

describe('what is done after a worktree is made', () => {
  const deps = (answer?: { ok?: boolean; error?: string; output?: string } | null) => {
    const notices: unknown[] = [];
    const api = vi.fn(() => Promise.resolve(answer));
    const startSession = vi.fn(() => Promise.resolve());
    const reload = vi.fn(() => Promise.resolve());
    const value: AfterCreateDeps = {
      api,
      setNotice: (notice) => {
        notices.push(notice);
      },
      reload,
      startSession,
    };
    return { value, notices, api, startSession, reload };
  };
  const outcome = (over: Partial<CreateOutcome['result']> = {}, extra: Partial<CreateOutcome> = {}): CreateOutcome => ({
    result: { worktree: { path: '/w/app.worktrees/feat', branch: 'feat' }, ...over },
    runPost: false,
    after: 'none',
    ...extra,
  });

  test('a plain creation says its name and reloads, and opens nothing for none', async () => {
    const d = deps();
    await wtAfterCreate('p', outcome(), d.value);
    expect(d.notices).toEqual([{ kind: 'ok', text: 'Created feat' }]);
    expect(d.reload).toHaveBeenCalledTimes(1);
    expect(d.api).not.toHaveBeenCalled();
    expect(d.startSession).not.toHaveBeenCalled();
  });

  test('the details and warnings are in the notice; a detached one is named by its folder', async () => {
    const d = deps();
    await wtAfterCreate('p', outcome({ worktree: { path: '/w/app.worktrees/det' }, copied: ['.env', '.key'], attached: true, warnings: ['one', 'two'] }), d.value);
    expect(d.notices).toEqual([{ kind: 'error', text: 'Created det (copied .env, .key; attached to the project). one. two' }]);
  });

  test('the post-create command is run when asked and there is one; its success and its failures are told', async () => {
    const ok = deps({ ok: true, output: 'done' });
    await wtAfterCreate('p', outcome({ postCreateCmd: 'npm i' }, { runPost: true }), ok.value);
    expect(ok.api).toHaveBeenCalledWith('runWorktreePostCreate', 'p', '/w/app.worktrees/feat');
    expect(ok.notices.at(-1)).toEqual({ kind: 'ok', text: 'Created feat. The post-create command finished.', output: 'done' });
    expect(ok.reload).toHaveBeenCalledTimes(2);

    const quiet = deps({ ok: true });
    await wtAfterCreate('p', outcome({ postCreateCmd: 'npm i' }, { runPost: true }), quiet.value);
    expect(quiet.notices.at(-1)).toMatchObject({ kind: 'ok', output: '' });

    const failed = deps({ ok: false, error: 'exit 1', output: 'log' });
    await wtAfterCreate('p', outcome({ postCreateCmd: 'npm i' }, { runPost: true }), failed.value);
    expect(failed.notices.at(-1)).toEqual({ kind: 'error', text: 'Created feat, but exit 1. The worktree is there.', output: 'log' });

    const none = deps(null);
    await wtAfterCreate('p', outcome({ postCreateCmd: 'npm i' }, { runPost: true }), none.value);
    expect(none.notices.at(-1)).toEqual({ kind: 'error', text: 'Created feat, but the post-create command failed. The worktree is there.', output: '' });
  });

  test('the command is not run when it was not asked for or there is none; a session is opened for what was chosen', async () => {
    const d = deps();
    await wtAfterCreate('p', outcome({ postCreateCmd: 'npm i' }, { runPost: false, after: 'terminal' }), d.value);
    expect(d.api).not.toHaveBeenCalled();
    expect(d.startSession).toHaveBeenCalledWith({ path: '/w/app.worktrees/feat' }, 'terminal');
    const e = deps();
    await wtAfterCreate('p', outcome({}, { runPost: true }), e.value);
    expect(e.api).not.toHaveBeenCalled();
  });
});
