// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab with its run, job and Management pages wired in, on the canned answers of wired-scenarios.ts: a run
// opened from the list and its sidebar, the workflow file of a run, the hooks of the pages, the host the Management
// pages get, and the check that the tab is the one on screen.
// Run: npx vitest run src/renderer/views/actions/wired.coverage.test.tsx
import { callsOf, first, must } from '../../../../testing/must';
import { nth } from '../../../../testing/nth';
import { partly } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';
import * as React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installKit } from '../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../testing/actions-coverage-kit';
import { ActionsTabController, actTabState, resetActionsTabState } from './tab/controller';
import type { Page } from './tab/types';
import { ACTIONS_HOOKS, WiredActionsTab, activeBody, renderActionsPage } from './wired';
import { PROJECT, SCENARIOS } from './wired-scenarios';
import { kept } from './kept';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const REPO = must(PROJECT.folders[0]).path;
let kit: Kit;
let controller: ActionsTabController | null = null;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });
const q = (selector: string): HTMLElement => first(document, selector);
const click = async (selector: string) => {
  fireEvent.click(q(selector));
  await settle();
};
/** The tab draws again (the next poll, a click elsewhere): what was read a moment ago shows. */
const redraw = async () => {
  act(() => {
    must(controller, 'the controller').bump();
  });
  await settle();
};

/** The tab on the canned answers of a scenario (with the changes the test makes), already drawn. */
async function open(results: Record<string, unknown> = must(SCENARIOS.flow).results, mutate: (kit: Kit) => void = () => {}) {
  kit = installKit(PROJECT, results);
  mutate(kit);
  const ref = React.createRef<ActionsTabController>();
  const view = render(
    <div id="host">
      <WiredActionsTab project={PROJECT} body={document.body} controllerRef={ref} />
    </div>,
  );
  await settle();
  controller = ref.current;
  return view;
}
const here = () => {
  const ctl = must(controller, 'the controller');
  return { controller: ctl, data: must(ctl.current(), 'the repository').data };
};
/** The event the hooks are given: they read none of it. */
const noEvent = () => partly<React.MouseEvent>({});
/** What a canned answer of the flow scenario gives when it is asked for nothing in particular. */
async function flowAnswer(method: string): Promise<Record<string, unknown>> {
  const call = must(SCENARIOS.flow).results[method];
  if (typeof call !== 'function') throw new Error(`the flow scenario has no ${method}`);
  return fieldsOf(await Reflect.apply(call, undefined, []));
}

beforeEach(() => {
  resetActionsTabState();
});
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
  controller = null;
  vi.useRealTimers();
});

describe('a run from the list', () => {
  test('opens its page, its sidebar and its jobs, and goes back', async () => {
    await open();
    expect(q('#act-summary').textContent).toContain('acme/widgets');
    await click('[data-act="open-run"][data-id="9001"]');
    expect(kit.api.getActionsRun).toHaveBeenCalled();
    expect(q('#act-side').textContent).toContain('Summary');
    expect(q('#act-main').textContent).toContain('Fix the');
    // Usage and the workflow file are tabs of the same page: no step on the stack.
    const stack = here().data.stack.length;
    await click('#act-side [data-act="run-tab"][data-tab="usage"]');
    expect(here().data.page).toMatchObject({ kind: 'run', tab: 'usage' });
    await click('#act-side [data-act="run-tab"][data-tab="summary"]');
    expect(here().data.stack).toHaveLength(stack);
    // A job opens from the sidebar, replacing nothing on the first step.
    await click('#act-side [data-act="open-job"][data-id="7"]');
    expect(here().data.page).toMatchObject({ kind: 'job', jobId: 7 });
    expect(kit.api.getActionsJob).toHaveBeenCalled();
    await click('#act-side [data-act="back"]');
    expect(here().data.page.kind).toBe('run');
  });

  test("the workflow file of a run is read at the run's commit, and shown", async () => {
    await open(must(SCENARIOS.flow).results);
    await click('[data-act="open-run"][data-id="9001"]');
    await click('#act-side [data-act="run-tab"][data-tab="workflow"]');
    await redraw();
    expect(kit.api.getActionsWorkflowFile).toHaveBeenCalled();
    expect(q('#act-main').textContent).toContain('Workflow file');
    expect(q('#act-yaml')).not.toBeNull();
    // The short commit opens the commit on GitHub, in the web panel.
    fireEvent.click(q('#act-main .act-file-head [data-act="open-commit"]'));
    expect(kit.web).toHaveLength(1);
    expect(must(kit.web[0]).url).toMatch(/^https:\/\/github\.com\/acme\/widgets\/commit\/[0-9a-f]{40}$/);
  });

  test('a file that could not be read says so and can be tried again', async () => {
    await open({ ...must(SCENARIOS.flow).results, getActionsWorkflowFile: { ok: false, error: 'No such file', code: 'not-found' } });
    await click('[data-act="open-run"][data-id="9001"]');
    await click('#act-side [data-act="run-tab"][data-tab="workflow"]');
    await redraw();
    expect(q('#act-main').textContent).toContain('Not found on GitHub');
    const before = callsOf(kit.api.getActionsWorkflows).length;
    await click('#act-main .act-empty [data-act="retry"]');
    expect(callsOf(kit.api.getActionsWorkflows).length).toBeGreaterThan(before);
  });

  test('a file with a warning shows it above the text', async () => {
    await open({ ...must(SCENARIOS.flow).results, getActionsWorkflowFile: { ok: true, text: 'name: CI', error: 'Truncated' } });
    await click('[data-act="open-run"][data-id="9001"]');
    await click('#act-side [data-act="run-tab"][data-tab="workflow"]');
    await redraw();
    expect(q('#act-main .act-banner--warn').textContent).toBe('Truncated');
    expect(q('#act-yaml').textContent).toBe('name: CI');
  });

  test('a file with no text shows an empty viewer', async () => {
    await open({ ...must(SCENARIOS.flow).results, getActionsWorkflowFile: { ok: true } });
    await click('[data-act="open-run"][data-id="9001"]');
    await click('#act-side [data-act="run-tab"][data-tab="workflow"]');
    await redraw();
    expect(q('#act-yaml').textContent).toBe('');
  });

  test('a workflow run by GitHub itself has no file to read', async () => {
    const answer = await flowAnswer('getActionsRun');
    await open({ ...must(SCENARIOS.flow).results, getActionsRun: { ...answer, workflow: { jobs: [], dynamic: true } } });
    await click('[data-act="open-run"][data-id="9001"]');
    await click('#act-side [data-act="run-tab"][data-tab="workflow"]');
    await redraw();
    expect(q('#act-main').textContent).toContain('GitHub runs this workflow itself');
    expect(kit.api.getActionsWorkflowFile).not.toHaveBeenCalled();
  });

  test('the run is read again after a poll, and the page says where it stands', async () => {
    await open(must(SCENARIOS.active).results);
    await click('[data-act="open-run"][data-id="9002"]');
    const before = callsOf(kit.api.getActionsRun).length;
    ACTIONS_HOOKS.load?.(here().controller, here().data.page, { quiet: true });
    await settle();
    expect(callsOf(kit.api.getActionsRun).length).toBeGreaterThan(before);
    expect(here().data.extra.get('run-token')).toBe(1);
    // A page that is only being opened reads itself.
    ACTIONS_HOOKS.load?.(here().controller, here().data.page, { quiet: false });
    expect(here().data.extra.get('run-token')).toBe(1);
  });
});

describe('what the run page asks of the tab', () => {
  test('the menus of the page, the rate, the reading again, the dialogs and the notice', async () => {
    const answer = await flowAnswer('getActionsRun');
    await open({ ...must(SCENARIOS.flow).results, getActionsRun: { ...answer, rate: { remaining: 150, limit: 5000 }, attempts: 2, attempt: 1 } });
    await click('[data-act="open-run"][data-id="9001"]');
    expect(here().data.rate).toEqual({ remaining: 150, limit: 5000 });
    expect(q('#act-notice').textContent).toContain('almost used up');
    // The attempts menu goes to another attempt of the run, replacing the page.
    await click('#act-main [data-act="attempt-menu"]');
    const attempts = nth(kit.menus, -1);
    expect(attempts.map((item) => item.label)).toEqual(['Latest #2', 'Attempt #1']);
    act(() => {
      must(attempts[1]).onClick?.();
    });
    await settle();
    expect(here().data.page).toMatchObject({ kind: 'run', attempt: 1 });
    // Re-run: the tab's own dialog.
    await click('#act-main [data-act="rerun-menu"]');
    const rerun = nth(kit.menus, -1);
    act(() => {
      must(rerun[0]).onClick?.();
    });
    expect(document.querySelector('.gg-dialog-overlay')).not.toBeNull();
    expect(here().controller.state.dialogOpen).toBe(true);
    fireEvent.click(q('.gg-dialog-cancel'));
    await settle();
    expect(here().controller.state.dialogOpen).toBe(false);
  });

  test('a run that could not be read can be tried again through the tab', async () => {
    await open(must(SCENARIOS.error).results);
    await click('[data-act="open-run"][data-id="9001"]');
    expect(q('#act-main').textContent).toContain('Not found on GitHub');
    const before = callsOf(kit.api.getActionsWorkflows).length;
    await click('#act-main [data-act="retry"]');
    expect(callsOf(kit.api.getActionsWorkflows).length).toBeGreaterThan(before);
  });
});

describe('the hooks', () => {
  test('load does nothing without a repository, nor for a page that reads itself', async () => {
    await open();
    const { controller: ctl } = here();
    const none = new ActionsTabController({ id: 'nobody' });
    ACTIONS_HOOKS.load?.(none, { kind: 'caches' }, { quiet: false });
    ACTIONS_HOOKS.load?.(ctl, { kind: 'file', path: 'a', ref: 'b' }, { quiet: true });
    expect(here().data.extra.has('manage')).toBe(false);
  });

  test('click does nothing without a repository, off a run, or for another action', async () => {
    await open();
    const { controller: ctl, data } = here();
    const target = (act: string, extra: Record<string, string> = {}) => {
      const el = document.createElement('button');
      Object.assign(el.dataset, { act, ...extra });
      return el;
    };
    const none = new ActionsTabController({ id: 'nobody' });
    ACTIONS_HOOKS.click?.(none, target('run-tab'), noEvent());
    expect(data.page.kind).toBe('runs');
    ACTIONS_HOOKS.click?.(ctl, target('run-tab'), noEvent());
    expect(data.page.kind).toBe('runs');
    ctl.go({ kind: 'run', runId: 900, attempt: null, tab: 'summary' });
    ACTIONS_HOOKS.click?.(ctl, target('unknown'), noEvent());
    expect(data.page.kind).toBe('run');
    ACTIONS_HOOKS.click?.(ctl, target('run-tab'), noEvent());
    expect(data.page).toMatchObject({ kind: 'run', tab: 'summary' });
    // A job that is not read yet takes the run of the page it replaces.
    ACTIONS_HOOKS.click?.(ctl, target('open-job', { id: '99' }), noEvent());
    expect(data.page).toMatchObject({ kind: 'job', runId: 900, jobId: 99 });
    ACTIONS_HOOKS.click?.(ctl, target('open-job', { id: '98' }), noEvent());
    expect(data.page).toMatchObject({ kind: 'job', jobId: 98 });
  });

  test('renderActionsPage draws a run or a job and the Management pages, and nothing for the others', async () => {
    await open();
    const { controller: ctl, data } = here();
    const pages: [Page, boolean][] = [
      [{ kind: 'run', runId: 900, attempt: null, tab: 'summary' }, true],
      [{ kind: 'job', runId: 900, jobId: 7, attempt: null }, true],
      [{ kind: 'caches' }, true],
      [{ kind: 'runners' }, true],
      [{ kind: 'deployments' }, true],
      [{ kind: 'runs', workflowId: null }, false],
      [{ kind: 'file', path: 'a', ref: 'b' }, false],
    ];
    for (const [page, drawn] of pages) {
      data.page = page;
      expect(renderActionsPage(ctl, data) === null).toBe(!drawn);
    }
  });
});

describe('the Management pages', () => {
  test('read their pages, and the host they get acts on the tab', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    await click('[data-act="nav-caches"]');
    expect(kit.api.getActionsCaches).toHaveBeenCalled();
    const { controller: ctl, data } = here();
    const manage = must(kept(data.extra, 'manage'), 'the Management controller');
    const host = manage.host;
    expect(host.projectId).toBe(PROJECT.id);
    expect(host.repoPath).toBe(REPO);
    expect(host.remote()).toBeNull();
    expect(host.canWrite()).toBe(true);
    host.setNotice({ kind: 'ok', text: 'Cleared' });
    expect(ctl.state.notice?.text).toBe('Cleared');
    host.setRate({ remaining: 3000 });
    expect(data.rate).toEqual({ remaining: 3000 });
    host.setDialogOpen(true);
    expect(ctl.state.dialogOpen).toBe(true);
    host.setDialogOpen(false);
    host.loaded();
    host.refreshSoon();
    host.openRun({ kind: 'run', runId: 5, attempt: null, tab: 'summary' });
    expect(data.page).toMatchObject({ kind: 'run', runId: 5 });
    const before = callsOf(kit.api.getActionsWorkflows).length;
    host.retry();
    expect(callsOf(kit.api.getActionsWorkflows).length).toBeGreaterThan(before);
    host.openGitHubPage('attestations');
    expect(kit.web.at(-1)?.url).toContain('attestations');
    await settle();
  });

  test('its links open in the panel, in the browser or as a commit', async () => {
    await open();
    await click('[data-act="nav-runners"]');
    const { data } = here();
    const host = must(kept(data.extra, 'manage'), 'the Management controller').host;
    const openExternal = vi.fn();
    window.api.openExternal = openExternal;
    host.openLink('link-view', { url: 'https://example.com/a', title: 'A page' });
    host.openLink('link-view', { url: 'https://example.com/b' });
    expect(kit.web.slice(-2)).toEqual([
      { url: 'https://example.com/a', title: 'A page' },
      { url: 'https://example.com/b', title: 'GitHub' },
    ]);
    host.openLink('link-browser', { url: 'https://example.com/c' });
    expect(openExternal).toHaveBeenCalledWith('https://example.com/c');
    const sha = 'abcdef1234567890abcdef1234567890abcdef12';
    host.openLink('open-commit', { sha });
    expect(kit.web.at(-1)).toEqual({ url: `https://github.com/acme/widgets/commit/${sha}`, title: 'abcdef1' });
    const count = kit.web.length;
    host.openLink('open-commit', { sha: 'nothex' });
    host.openLink('open-commit', {});
    expect(kit.web).toHaveLength(count);
    data.repo = null;
    host.openLink('open-commit', { sha });
    expect(kit.web).toHaveLength(count);
    Reflect.deleteProperty(window, 'api');
    host.openLink('link-browser', { url: 'https://example.com/c' });
  });

  test('the deployments page opens a run, and each page is shown where it belongs', async () => {
    await open();
    await click('[data-act="nav-deployments"]');
    expect(kit.api.getActionsDeployments).toHaveBeenCalled();
    await click('[data-act="nav-caches"]');
    expect(here().data.page.kind).toBe('caches');
    ACTIONS_HOOKS.load?.(here().controller, { kind: 'runners' }, { quiet: true });
    await settle();
    expect(kit.api.getActionsRunners).toHaveBeenCalled();
  });
});

describe('activeBody', () => {
  const project = { id: 'p1' };

  beforeEach(() => {
    kit = installKit({ ...PROJECT, id: 'p1' });
  });

  test('a body that left the page is not the one on screen', () => {
    const body = document.createElement('div');
    expect(activeBody(project, body)).toBe(false);
    document.body.appendChild(body);
    expect(activeBody(project, body)).toBe(true);
    body.remove();
    expect(activeBody(project, null)).toBe(true);
  });

  test('another selected project, another tab or another Git view is not it either', async () => {
    const { pageDeps } = await import('./page-deps');
    pageDeps.selectedProject = () => ({ id: 'other' });
    expect(activeBody(project, null)).toBe(false);
    pageDeps.selectedProject = () => null;
    expect(activeBody(project, null)).toBe(false);
    pageDeps.selectedProject = () => ({ id: 'p1' });
    pageDeps.projectTab = () => 'sessions';
    expect(activeBody(project, null)).toBe(false);
    pageDeps.projectTab = () => 'git';
    pageDeps.projectGitView = () => 'changes';
    expect(activeBody(project, null)).toBe(false);
  });

  test('the state of a tab that left is kept by its project', () => {
    expect(actTabState('p1')).toBe(actTabState('p1'));
  });
});
