// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab as a whole on a canned window.api: the repositories and their tabs, the remote, the header, the
// notice, the sidebar, the page of a workflow file and the window coming back to the front. What a click does by its
// action, and the filters: ActionsTab.clicks.test.tsx.
// Run: npx vitest run src/renderer/views/actions/tab/ActionsTab.coverage-b.test.tsx
import { callsOf, must } from '../../../../../testing/must';
import { queryOf } from '../../../../../testing/test-dom';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { REPO_PATH, ciWorkflow } from '../../../../../testing/actions-coverage-kit';
import { RUN, REPO_INFO, WORKFLOWS, project, kit, controller, install, settle, q, qa, click, here, base, open, tabLifecycle } from '../../../../../testing/actions-tab-rig';
import { pageDeps } from '../page-deps';
import { ActionsTab } from './ActionsTab';
import { wireProjectPage } from '../../../app/wire/project-page';

wireProjectPage();

tabLifecycle();

describe('the repositories', () => {
  test('says so when no folder is attached', async () => {
    await open(base(), {}, []);
    expect(document.body.textContent).toContain('No folders attached');
  });

  test('says so too when the list of repositories was never filled', async () => {
    install(base());
    pageDeps.prLoadRepositories = () => Promise.resolve();
    render(<ActionsTab project={project} />);
    await settle();
    expect(document.body.textContent).toContain('No folders attached');
  });

  test('says a folder is not a Git repository, and its tabs choose the repository', async () => {
    await open(base(), {}, [{ path: '/home/user/plain', git: false, title: 'Plain one' }, { path: REPO_PATH, label: 'Shop', colorKey: 'a' }, { path: 'C:\\work\\lib' }, { path: '/' }, { path: '' }]);
    expect(document.body.textContent).toContain('Not a Git repository');
    expect(q('.git-empty-state').textContent).toContain('/home/user/plain');
    const names = qa('.gg-repo-name');
    expect(names.map((n) => n.textContent)).toEqual(['plain', 'Shop', 'lib', '/', '']);
    expect(must(names[0]).getAttribute('title')).toBe('Plain one');
    expect(must(names[0]).getAttribute('aria-selected')).toBe('true');
    // The tab that is shown is chosen again: nothing changes.
    const version = controller.getVersion();
    fireEvent.click(must(names[0]));
    expect(controller.getVersion()).toBe(version);
    fireEvent.click(must(names[1]));
    await settle();
    expect(controller.state.selectedRepo).toBe(REPO_PATH);
    expect(q('#act-summary').getAttribute('title')).toBe(REPO_PATH);
    expect(kit.api.getActionsWorkflows).toHaveBeenCalled();
  });

  test('choosing a repository drops the notice', async () => {
    await open(base(), {}, [{ path: REPO_PATH }, { path: '/home/user/other' }]);
    controller.setNotice({ kind: 'ok', text: 'Old' });
    fireEvent.click(must(qa('.gg-repo-name')[1]));
    await settle();
    expect(controller.state.notice).toBeNull();
  });

  test('a repository whose remotes are not known has no choice of remote', async () => {
    await open();
    (here().data as { remotes?: unknown }).remotes = undefined;
    act(() => {
      controller.bump();
    });
    expect(document.querySelector('#act-remote')).toBeNull();
    expect(q('#act-remote-slot')).not.toBeNull();
  });

  test("a remote chosen from two reads that remote's workflows, and the choice is saved", async () => {
    const results = base();
    results.getActionsWorkflows = {
      ok: true,
      workflows: WORKFLOWS,
      lockfile: false,
      repo: { ...REPO_INFO },
      remotes: [
        { name: 'origin', slug: 'acme/widgets' },
        { name: 'upstream', slug: 'big/widgets' },
      ],
    };
    await open(results);
    const select = queryOf(document, '#act-remote', HTMLSelectElement);
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['origin · acme/widgets', 'upstream · big/widgets']);
    expect(select.value).toBe('origin');
    const save = vi.fn();
    pageDeps.prSaveRemote = save;
    fireEvent.change(select, { target: { value: 'upstream' } });
    await settle();
    expect(save).toHaveBeenCalledWith(project.id, REPO_PATH, 'upstream');
    expect(here().data.remote).toBe('upstream');
    expect(here().data.remotes).toHaveLength(2);
    expect(callsOf(kit.api.getActionsWorkflows).at(-1)?.[2]).toMatchObject({ remote: 'upstream' });
    expect(q('#act-remote')).not.toBeNull();
    // One remote needs no choice.
    expect(document.querySelector('#act-remote option[value="upstream"]')).not.toBeNull();
  });
});

describe('the header and the notice', () => {
  test('the menu button opens the sidebar, Refresh reads again and clears the notice, the notice closes', async () => {
    await open();
    const toggle = q('#act-side-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(q('#act-layout')).toHaveClass('is-side-open');
    fireEvent.click(toggle);
    expect(q('#act-layout')).not.toHaveClass('is-side-open');
    act(() => {
      controller.setNotice({ kind: 'error', text: 'Broke' });
    });
    expect(q('#act-notice').textContent).toBe('Broke');
    act(() => {
      fireEvent.click(q('.wt-notice-close'));
    });
    expect(q('#act-notice').textContent).toBe('');
    act(() => {
      controller.setNotice({ kind: 'busy', text: 'Working' });
    });
    expect(q('.wt-notice .git-loading-dot')).not.toBeNull();
    expect(document.querySelector('.wt-notice-close')).toBeNull();
    const before = callsOf(kit.api.getActionsWorkflows).length;
    await click('#act-refresh');
    expect(controller.state.notice).toBeNull();
    expect(callsOf(kit.api.getActionsWorkflows).length).toBeGreaterThan(before);
  });

  test('an error of the workflows takes the page, with Try again', async () => {
    const results = base();
    results.getActionsWorkflows = { ok: false, code: 'gh-auth', error: 'Sign in' };
    results.getActionsRuns = () => new Promise(() => {});
    await open(results);
    expect(q('#act-main').textContent).toContain('Sign in to GitHub');
    const before = callsOf(kit.api.getActionsWorkflows).length;
    await click('#act-main [data-act="retry"]');
    expect(callsOf(kit.api.getActionsWorkflows).length).toBeGreaterThan(before);
  });

  test('the window coming back to the front reads again', async () => {
    await open();
    const before = callsOf(kit.api.getActionsWorkflows).length;
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 10 * 60_000);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(callsOf(kit.api.getActionsWorkflows).length).toBeGreaterThan(before);
  });

  test('a tab handed a controller ref and an isActive uses them, and without them draws the tab alone', async () => {
    const active = vi.fn(() => false);
    await open(base(), { isActive: active });
    expect(controller.isActive).toBe(active);
    cleanup();
    kit.restore();
    install(base());
    render(<ActionsTab project={project} />);
    await settle();
    expect(q('#act-summary')).not.toBeNull();
  });
});

describe('the sidebar', () => {
  test('its entries go to the pages they name', async () => {
    await open();
    await click('[data-act="nav-workflow"][data-id="11"]');
    expect(here().data.page).toMatchObject({ kind: 'runs', workflowId: 11 });
    here().data.query = 'is:failure';
    await click('[data-act="nav-all"]');
    expect(here().data.page).toEqual({ kind: 'runs', workflowId: null });
    expect(here().data.query).toBe('');
    await click('[data-act="nav-caches"]');
    expect(here().data.page.kind).toBe('caches');
    await click('[data-act="nav-runners"]');
    expect(here().data.page.kind).toBe('runners');
    await click('[data-act="nav-pending"]');
    expect(here().data.page.kind).toBe('pending');
    await click('[data-act="nav-deployments"]');
    expect(here().data.page.kind).toBe('deployments');
    // With no page of their own to draw them, these pages leave the area empty.
    expect(q('#act-main').textContent).toBe('');
  });

  test('Show more workflows lists them all', async () => {
    const results = base();
    results.getActionsWorkflows = { ok: true, workflows: Array.from({ length: 60 }, (_, i) => ciWorkflow({ id: 100 + i, name: `W${i}` })), lockfile: false, repo: { ...REPO_INFO }, remotes: [] };
    await open(results);
    expect(qa('[data-act="nav-workflow"]')).toHaveLength(50);
    await click('[data-act="nav-more"]');
    expect(qa('[data-act="nav-workflow"]')).toHaveLength(60);
  });

  test("GitHub's own pages and the lockfile open in the web panel", async () => {
    await open();
    await click('[data-act="nav-github"][data-page="usageMetrics"]');
    expect(kit.web.at(-1)).toEqual({ url: 'https://github.com/acme/widgets/actions/metrics/usage', title: 'Usage metrics' });
    await click('[data-act="nav-lockfile"]');
    expect(kit.web.at(-1)).toEqual({ url: 'https://github.com/acme/widgets/blob/main/.github/workflows/actions.lock', title: 'actions.lock' });
    Reflect.deleteProperty(must(here().data.repo, 'the repository'), 'defaultBranch');
    await click('[data-act="nav-lockfile"]');
    expect(kit.web.at(-1)?.url).toContain('/blob/HEAD/');
    here().data.repo = null;
    const count = kit.web.length;
    await click('[data-act="nav-lockfile"]');
    expect(kit.web).toHaveLength(count);
  });

  test('the sidebar of a run has the summary, the jobs and the details', async () => {
    await open();
    const data = here().data;
    data.extra.set('run:5@', { data: { run: { ...RUN, id: 5 }, jobs: [{ id: 8, name: 'Build', status: 'completed', conclusion: 'success' }] }, loading: false });
    act(() => {
      controller.go({ kind: 'run', runId: 5, attempt: null, tab: 'usage' });
    });
    expect(q('#act-side .act-back').textContent).toBe('CI');
    expect(q('[data-act="run-tab"][data-tab="usage"]')).toHaveClass('is-on');
    expect(q('[data-act="run-tab"][data-tab="summary"]')).not.toHaveClass('is-on');
    expect(q('[data-act="open-job"][data-id="8"]').textContent).toBe('Build');
    act(() => {
      controller.go({ kind: 'job', runId: 5, jobId: 8, attempt: null });
    });
    expect(q('[data-act="open-job"][data-id="8"]')).toHaveClass('is-on');
    expect(q('[data-act="run-tab"][data-tab="summary"]')).not.toHaveClass('is-on');
    // No run read yet: a back arrow, and the jobs are being read or there are none.
    data.extra.set('run:6@', { data: null, loading: true });
    act(() => {
      controller.go({ kind: 'run', runId: 6, attempt: null, tab: '' });
    });
    expect(q('#act-side .act-back').textContent).toBe('Back');
    expect(q('#act-side').textContent).toContain('Reading…');
    expect(q('[data-act="run-tab"][data-tab="summary"]')).toHaveClass('is-on');
    act(() => {
      controller.go({ kind: 'run', runId: 7, attempt: null, tab: 'summary' });
    });
    expect(q('#act-side').textContent).toContain('No jobs');
    data.extra.set('run:8@', { data: { run: RUN }, loading: false });
    act(() => {
      controller.go({ kind: 'run', runId: 8, attempt: null, tab: 'summary' });
    });
    expect(q('#act-side').textContent).toContain('No jobs');
  });
});

describe('a page the tab draws itself', () => {
  test('a page that others draw is drawn by renderPage, and handles its own clicks', async () => {
    const hooksClick = vi.fn();
    const renderPage = vi.fn(() => (
      <button type="button" data-act="own-action">
        Mine
      </button>
    ));
    await open(base(), { renderPage, hooks: { click: hooksClick } });
    act(() => {
      controller.go({ kind: 'run', runId: 1, attempt: null, tab: 'summary' });
    });
    expect(q('#act-main').textContent).toBe('Mine');
    // The page's clicks are the page's: the tab's handler does not see one in the page area.
    await click('#act-main [data-act="own-action"]');
    expect(hooksClick).not.toHaveBeenCalled();
    // The sidebar's are the tab's, and an action it does not know goes to the hook.
    const own = document.createElement('button');
    own.dataset.act = 'run-tab';
    q('#act-side').appendChild(own);
    fireEvent.click(own);
    expect(hooksClick).toHaveBeenCalledTimes(1);
  });

  test('a workflow file is read, shown, or explained', async () => {
    await open();
    await click('[data-act="nav-workflow"][data-id="11"]');
    await click('[data-act="view-workflow-file"]');
    expect(here().data.page).toEqual({ kind: 'file', path: '.github/workflows/ci.yml', ref: 'main' });
    expect(q('#act-main h2').textContent).toBe('.github/workflows/ci.yml');
    expect(q('#act-yaml').textContent).toBe('name: CI');
    await click('#act-main [data-act="back"]');
    expect(here().data.page.kind).toBe('runs');
  });

  test('a file being read, one that failed and one with a warning', async () => {
    const results = base();
    results.getActionsWorkflowFile = () => new Promise(() => {});
    await open(results);
    act(() => {
      controller.go({ kind: 'file', path: 'a.yml', ref: 'main' });
    });
    expect(q('#act-main').textContent).toContain('Reading the workflow file…');
    cleanup();
    kit.restore();
    const failing = base();
    failing.getActionsWorkflowFile = { ok: false, error: 'No such file', code: 'not-found' };
    await open(failing);
    act(() => {
      controller.go({ kind: 'file', path: 'a.yml', ref: 'main' });
    });
    await settle();
    expect(q('#act-main').textContent).toContain('Not found on GitHub');
    cleanup();
    kit.restore();
    const warned = base();
    warned.getActionsWorkflowFile = { ok: true, text: 'name: x', error: 'Truncated' };
    await open(warned);
    act(() => {
      controller.go({ kind: 'file', path: 'a.yml', ref: 'main' });
    });
    await settle();
    expect(q('#act-main .act-banner--warn').textContent).toBe('Truncated');
    expect(q('#act-yaml').textContent).toBe('name: x');
    cleanup();
    kit.restore();
    const plain = base();
    plain.getActionsWorkflowFile = { ok: true };
    await open(plain);
    act(() => {
      controller.go({ kind: 'file', path: 'a.yml', ref: 'main' });
    });
    await settle();
    expect(q('#act-yaml').textContent).toBe('');
  });

  test('a file whose entry was never made shows the same wait', async () => {
    await open();
    here().data.page = { kind: 'file', path: 'z.yml', ref: 'dev' };
    act(() => {
      controller.bump();
    });
    expect(q('#act-main').textContent).toContain('Reading the workflow file…');
  });
});
