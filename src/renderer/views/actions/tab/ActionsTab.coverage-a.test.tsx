// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pieces of the Actions tab one by one: a state's icon, the error block, the sidebar of workflows, the words over
// the list of runs, a run's row, the list with its pages, the head of a workflow and the viewer of a workflow file.
// Run: npx vitest run src/renderer/views/actions/tab/ActionsTab.coverage-a.test.tsx
import { must } from '../../../../../testing/must';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installKit, readyController, REPO_PATH, ciWorkflow } from '../../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../../testing/actions-coverage-kit';
import { ErrorBlock, Loading, RunRow, RunsList, Sidebar, StateIcon, WorkflowHead, YamlViewer, countText, runMetaText } from './ActionsTab';
import { actRepoData, resetActionsTabState } from './controller';
import type { DispatchForm, Entry, Run, RunsAnswer, Workflow } from './types';

let kit: Kit;
beforeEach(() => { kit = installKit({ id: 'p', name: 'p', root: REPO_PATH, folders: [{ path: REPO_PATH }] }); });
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
  const win = window as unknown as Record<string, unknown>;
  delete win.createCodeEditor;
  delete win.createReadOnlyViewer;
});

const RUN: Run = { id: 1, number: 7, title: 'Fix the cart', workflow: 'CI', event: 'push', status: 'completed', conclusion: 'success', branch: 'main', sha: 'abcdef1234567890abcdef1234567890abcdef12', actor: 'ada', createdAt: '2026-01-10T11:00:00Z', startedAt: '2026-01-10T11:00:05Z', updatedAt: '2026-01-10T11:05:00Z', url: 'https://github.com/acme/widgets/actions/runs/1' };
const run = (extra: Partial<Run> = {}): Run => ({ ...RUN, ...extra });
const entry = <T,>(extra: Partial<Entry<T>> = {}): Entry<T> => ({ data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0, ...extra });
const answer = (runs: Run[], total = runs.length, extra: Partial<RunsAnswer> = {}): Entry<RunsAnswer> => entry({ data: { ok: true, total, runs, ...extra } });

describe('StateIcon', () => {
  test('draws the icon of its bucket, with its words for a screen reader', () => {
    render(<StateIcon state={{ key: 'success', bucket: 'success', label: 'Success', a11y: 'completed successfully', verb: 'succeeded' }} />);
    const state = screen.getByRole('img');
    expect(state).toHaveClass('act-state--success');
    expect(state).toHaveAttribute('aria-label', 'completed successfully');
    expect(state).toHaveAttribute('title', 'Success');
  });

  test('a state that is missing is a queued one, a bucket with no icon takes the queued icon, a label stands for no words', () => {
    const { container, rerender } = render(<StateIcon state={null} size={20} />);
    expect(container.querySelector('.act-state--queued')).not.toBeNull();
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('20');
    const queuedIcon = container.querySelector('svg')?.innerHTML;
    rerender(<StateIcon state={{ key: 'x', bucket: 'bogus' as never, label: 'Strange', a11y: '', verb: '' }} />);
    expect(container.querySelector('svg')?.innerHTML).toBe(queuedIcon);
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', 'Strange');
  });
});

describe('Loading and ErrorBlock', () => {
  test('Loading says what it is reading', () => {
    render(<Loading text="Reading things…" />);
    expect(screen.getByText('Reading things…')).toBeInTheDocument();
  });

  test('an error has the title of its code, or says what could not be read', () => {
    const { container, rerender } = render(<ErrorBlock entry={{ error: 'No gh', errorCode: 'gh-missing' }} />);
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('The GitHub CLI is needed');
    expect(container.textContent).toContain('No gh');
    rerender(<ErrorBlock entry={{ error: 'Odd', errorCode: 'something-else' }} what="The page" />);
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('The page could not be read');
    rerender(<ErrorBlock entry={{ error: 'Odd', errorCode: null }} />);
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('GitHub Actions could not be read');
  });

  test('a repository with no GitHub remote gets our words, an error with no text an empty line, and Try again calls back', () => {
    const retry = vi.fn();
    const { container, rerender } = render(<ErrorBlock entry={{ error: 'ignored', errorCode: 'no-github-remote' }} onRetry={retry} />);
    expect(container.textContent).toContain('this one has no GitHub remote');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    rerender(<ErrorBlock entry={{ error: null, errorCode: null }} />);
    expect(must(container.querySelectorAll('.git-empty-state > div')[1]).textContent).toBe('');
  });
});

describe('Sidebar', () => {
  const workflows = (n: number): Workflow[] => Array.from({ length: n }, (_, i) => ciWorkflow({ id: 100 + i, name: `Workflow ${i}`, path: `.github/workflows/w${i}.yml` }));
  const side = (list: Workflow[], extra: { loading?: boolean; lockfile?: boolean; sideAll?: boolean; page?: ReturnType<typeof actRepoData>['page'] } = {}) => {
    const data = actRepoData();
    data.workflows = entry({ data: { workflows: list, lockfile: !!extra.lockfile }, loading: !!extra.loading });
    data.sideAll = !!extra.sideAll;
    if (extra.page) data.page = extra.page;
    return render(<Sidebar data={data} />).container;
  };

  test('lists the workflows, with the one on the page marked, the state of the disabled ones and the title of each', () => {
    const container = side([ciWorkflow(), ciWorkflow({ id: 12, name: 'Old', state: 'disabled_manually' }), ciWorkflow({ id: 13, name: 'Idle', state: 'disabled_inactivity' }), ciWorkflow({ id: 14, name: 'Gone', state: 'deleted', dynamic: true })], { page: { kind: 'runs', workflowId: 11 } });
    expect(container.querySelector('[data-id="11"]')).toHaveClass('is-on');
    expect(container.querySelector('[data-id="12"] .act-nav-tag')?.textContent).toBe('Disabled');
    expect(container.querySelector('[data-id="13"] .act-nav-tag')?.textContent).toBe('Disabled');
    expect(container.querySelector('[data-id="14"] .act-nav-tag')?.textContent).toBe('Deleted');
    expect(container.querySelector('[data-id="11"]')?.getAttribute('title')).toBe('.github/workflows/ci.yml');
    expect(container.querySelector('[data-id="14"]')?.getAttribute('title')).toBe('Gone (run by GitHub)');
    expect(container.querySelector('[data-act="nav-all"]')).not.toHaveClass('is-on');
    expect(container.querySelector('[data-act="nav-lockfile"]')).toBeNull();
  });

  test('shows fifty workflows and a button for the rest, or all of them', () => {
    const container = side(workflows(55));
    expect(container.querySelectorAll('[data-act="nav-workflow"]')).toHaveLength(50);
    expect(container.querySelector('[data-act="nav-more"]')).not.toBeNull();
    cleanup();
    const all = side(workflows(55), { sideAll: true });
    expect(all.querySelectorAll('[data-act="nav-workflow"]')).toHaveLength(55);
    expect(all.querySelector('[data-act="nav-more"]')).toBeNull();
  });

  test('says it is reading, or that there are none, and marks the page of Management that is shown', () => {
    expect(side([], { loading: true }).textContent).toContain('Reading…');
    cleanup();
    expect(side([]).textContent).toContain('No workflows');
    cleanup();
    const container = side([], { lockfile: true, page: { kind: 'deployments' } });
    expect(container.querySelector('[data-act="nav-deployments"]')).toHaveClass('is-on');
    expect(container.querySelector('[data-act="nav-lockfile"]')).not.toBeNull();
    expect(container.querySelector('[data-act="nav-all"]')).not.toHaveClass('is-on');
    cleanup();
    const noData = actRepoData();
    expect(render(<Sidebar data={noData} />).container.textContent).toContain('No workflows');
  });
});

describe('the words over the list', () => {
  const data = (query: string) => ({ ...actRepoData(), query });

  test('countText counts the runs, with a plus past the most GitHub shows and a singular for one', () => {
    expect(countText(data(''), answer([], 123))).toBe('123 workflow runs');
    expect(countText(data(''), answer([], 1))).toBe('1 workflow run');
    expect(countText(data(''), answer([], 3000))).toBe('2,500+ workflow runs');
    expect(countText(data(''), undefined)).toBe('0 workflow runs');
    expect(countText(data(''), entry())).toBe('0 workflow runs');
  });

  test('a filter says results, and a word of text says how many of the page match', () => {
    expect(countText(data('is:failure'), answer([], 4))).toBe('4 workflow run results');
    expect(countText(data('is:failure'), answer([], 1))).toBe('1 workflow run result');
    expect(countText(data('cart'), answer([run(), run({ id: 2, title: 'Other', workflow: 'Deploy' })]))).toBe('1 of this page\'s 2 runs match "cart"');
    expect(countText(data('cart'), undefined)).toBe('0 of this page\'s 0 runs match "cart"');
    expect(countText(data('cart'), entry())).toBe('0 of this page\'s 0 runs match "cart"');
  });

  test('runMetaText names the workflow, the number and the trigger', () => {
    expect(runMetaText(RUN)).toBe('CI #7: Commit abcdef1 pushed by ada');
  });
});

describe('RunRow', () => {
  const NOW = new Date('2026-01-10T12:00:00Z');
  const row = (r: Run) => render(<RunRow run={r} now={NOW} />).container;

  test('shows the title, the trigger, the branch, the time since and how long it took', () => {
    const c = row(run());
    expect(c.querySelector('.act-run-title')?.textContent).toBe('Fix the cart');
    expect(c.querySelector('.act-run-meta')?.textContent).toBe('CI #7: Commit abcdef1 pushed by ada');
    expect(c.querySelector('.act-branch')?.textContent).toBe('main');
    expect(c.querySelector('.act-run')).toHaveAttribute('aria-label', 'completed successfully: Fix the cart');
    expect(c.querySelector('.act-run-when')?.textContent).toContain('a while ago');
    expect(c.querySelector('.act-run-when')?.textContent).toContain('4m 55s');
  });

  test('a run with no title takes its workflow, one with no branch or from a merge group has no branch, one with no date no time', () => {
    expect(row(run({ title: '' })).querySelector('.act-run-title')?.textContent).toBe('CI');
    cleanup();
    const noBranch = run();
    delete noBranch.branch;
    expect(row(noBranch).querySelector('.act-branch')).toBeNull();
    cleanup();
    expect(row(run({ event: 'merge_group' })).querySelector('.act-branch')).toBeNull();
    cleanup();
    const undated = row(run({ createdAt: null }));
    expect(undated.querySelector('.act-run-when span')?.getAttribute('title')).toBe('');
    expect(undated.querySelector('.act-run-when span')?.textContent).toBe('');
  });

  test('the branch of a run from a fork names the fork\'s owner', () => {
    const c = row(run({ headRepository: 'someone/widgets', fromFork: true, branch: 'fix' }));
    expect(c.querySelector('.act-branch')?.textContent).toBe('someone:fix');
    expect(c.querySelector('.act-branch')?.getAttribute('title')).toBe('someone/widgets:fix');
    cleanup();
    const plain = row(run({ headRepository: 'acme/widgets', fromFork: false, branch: 'fix' }));
    expect(plain.querySelector('.act-branch')?.textContent).toBe('fix');
    expect(plain.querySelector('.act-branch')?.getAttribute('title')).toBe('fix');
    cleanup();
    const noRepo = run({ fromFork: true, branch: 'fix' });
    delete noRepo.headRepository;
    expect(row(noRepo).querySelector('.act-branch')?.textContent).toBe('fix');
  });

  test('says how a run is doing: queued, waiting, running with or without time', () => {
    expect(row(run({ status: 'queued', conclusion: null })).querySelector('.act-run-when')?.textContent).toContain('Queued');
    cleanup();
    expect(row(run({ status: 'waiting', conclusion: null })).querySelector('.act-run-when')?.textContent).toContain('Waiting');
    cleanup();
    expect(row(run({ status: 'in_progress', conclusion: null, startedAt: '2026-01-10T11:58:00Z', createdAt: '2026-01-10T11:57:00Z' })).querySelector('.act-run-when')?.textContent).toContain('2m 0s…');
    cleanup();
    expect(row(run({ status: 'in_progress', conclusion: null, startedAt: null, createdAt: null, updatedAt: null })).querySelector('.act-run-when')?.textContent).toContain('In progress');
  });
});

describe('RunsList', () => {
  const list = (e: Entry<RunsAnswer> | undefined, query = '', pageNo = 1) => {
    const data = actRepoData();
    data.query = query;
    data.pageNo = pageNo;
    return render(<RunsList data={data} entry={e} />).container;
  };

  test('says it is reading when there is no entry, or one that is loading with nothing yet', () => {
    expect(list(undefined).textContent).toContain('Reading workflow runs…');
    cleanup();
    expect(list(entry({ loading: true })).textContent).toContain('Reading workflow runs…');
  });

  test('an error with nothing to show is an error block, but runs already read stay when a later read failed', () => {
    expect(list(entry({ error: 'Boom', errorCode: 'gh-auth' })).textContent).toContain('Sign in to GitHub');
    cleanup();
    expect(list({ ...answer([run()]), error: 'Boom' }).querySelectorAll('.act-run')).toHaveLength(1);
  });

  test('an entry with no data and no error shows an empty list', () => {
    expect(list(entry()).textContent).toContain('There are no workflow runs yet.');
  });

  test('says there are no runs, or none that match, with a way to clear the filter', () => {
    const none = list(answer([], 0));
    expect(none.textContent).toContain('There are no workflow runs yet.');
    expect(none.querySelector('[data-act="clear-filter"]')).toBeNull();
    cleanup();
    const filtered = list(answer([run()]), 'nothing-matches-this');
    expect(filtered.textContent).toContain('No results matched your search.');
    expect(filtered.querySelector('[data-act="clear-filter"]')).not.toBeNull();
  });

  test('shows the notice main gave instead of the runs', () => {
    expect(list(answer([run()], 1, { notice: 'Too many to list.' })).querySelector('.act-empty-list')?.textContent).toBe('Too many to list.');
  });

  test('lists the runs that match the text, and pages of 25 with Previous and Next', () => {
    const many = ['Alpha', 'Beta', 'Gamma'].map((title, i) => run({ id: i + 1, title }));
    const first = list(answer(many, 60));
    expect(first.querySelectorAll('.act-run')).toHaveLength(3);
    expect(first.textContent).toContain('Page 1 of 3');
    expect(first.querySelector('[data-act="page-prev"]')).toBeDisabled();
    expect(first.querySelector('[data-act="page-next"]')).not.toBeDisabled();
    cleanup();
    const last = list(answer(many, 60), '', 3);
    expect(last.querySelector('[data-act="page-next"]')).toBeDisabled();
    cleanup();
    expect(list(answer(many, 3)).querySelector('.act-pager')).toBeNull();
    cleanup();
    expect(list(answer(many, 999_999)).textContent).toContain('Page 1 of 1000+');
    cleanup();
    expect(list(answer(many), 'beta').querySelectorAll('.act-run')).toHaveLength(1);
    cleanup();
    const bare = list(entry({ data: { total: 0, runs: undefined as unknown as Run[] } }));
    expect(bare.textContent).toContain('There are no workflow runs yet.');
  });
});

describe('WorkflowHead', () => {
  const form = (extra: Partial<DispatchForm> = {}): Entry<DispatchForm> => entry({ data: { available: true, fields: [], ...extra } });
  const head = (workflow: Workflow, options: { canWrite?: boolean; form?: Entry<DispatchForm> } = {}) => {
    const ctl = readyController({ canWrite: options.canWrite ?? true });
    return render(<WorkflowHead data={ctl.repoData(REPO_PATH)} workflow={workflow} form={options.form} />).container;
  };

  test('shows the name and the file, which opens, and the menu', () => {
    const c = head(ciWorkflow());
    expect(c.querySelector('h2')?.textContent).toBe('CI');
    expect(c.querySelector('[data-act="view-workflow-file"]')?.textContent).toBe('ci.yml');
    expect(c.querySelector('[data-act="workflow-menu"]')).not.toBeNull();
    expect(c.querySelector('.act-banner')).toBeNull();
  });

  test('a workflow run by GitHub has no file', () => {
    const c = head(ciWorkflow({ dynamic: true }));
    expect(c.textContent).toContain('Run by GitHub');
    expect(c.querySelector('[data-act="view-workflow-file"]')).toBeNull();
  });

  test('a workflow with a dispatch trigger can be run by those who may write', () => {
    expect(head(ciWorkflow(), { form: form() }).querySelector('[data-act="dispatch"]')).not.toBeNull();
    cleanup();
    expect(head(ciWorkflow(), { form: form(), canWrite: false }).querySelector('[data-act="dispatch"]')).toBeNull();
    cleanup();
    expect(head(ciWorkflow(), { form: form({ available: false }) }).querySelector('[data-act="dispatch"]')).toBeNull();
    cleanup();
    expect(head(ciWorkflow({ state: 'disabled_manually' }), { form: form() }).querySelector('[data-act="dispatch"]')).toBeNull();
    cleanup();
    expect(head(ciWorkflow(), { form: entry() }).querySelector('[data-act="dispatch"]')).toBeNull();
  });

  test('a disabled workflow says why, and may be enabled by a writer', () => {
    const manual = head(ciWorkflow({ state: 'disabled_manually' }));
    expect(manual.textContent).toContain('This workflow was disabled manually.');
    expect(manual.querySelector('[data-act="enable"]')).not.toBeNull();
    cleanup();
    expect(head(ciWorkflow({ state: 'disabled_inactivity' })).textContent).toContain('60 days');
    cleanup();
    expect(head(ciWorkflow({ state: 'disabled_fork' })).textContent).toContain('disabled in this fork');
    cleanup();
    expect(head(ciWorkflow({ state: 'disabled_manually' }), { canWrite: false }).querySelector('[data-act="enable"]')).toBeNull();
    cleanup();
    expect(head(ciWorkflow({ state: 'unknown_state' })).querySelector('.act-banner')).toBeNull();
  });

  test('the schedules are listed with their time zone', () => {
    const c = head(ciWorkflow(), { form: form({ available: false, schedule: [{ cron: '0 3 * * 1', timezone: 'UTC' }, { cron: '0 4 * * *' }] }) });
    expect(c.querySelector('.act-banner--quiet')?.textContent).toBe('Runs on a schedule: 0 3 * * 1 (UTC), 0 4 * * *');
  });
});

describe('YamlViewer', () => {
  test('shows the text as it is when the page has no editor', () => {
    const { container } = render(<YamlViewer text={'name: CI'} filePath=".github/workflows/ci.yml" />);
    expect(container.querySelector('pre')?.textContent).toBe('name: CI');
  });

  test('hands the text to the editor\'s read-only viewer, named after the file', () => {
    const viewer = vi.fn();
    const win = window as unknown as Record<string, unknown>;
    win.createCodeEditor = vi.fn();
    win.createReadOnlyViewer = viewer;
    const { container, rerender } = render(<YamlViewer text={'name: CI'} filePath=".github/workflows/ci.yml" />);
    expect(container.querySelector('pre')).toBeNull();
    expect(viewer).toHaveBeenCalledWith(container.querySelector('#act-yaml'), 'name: CI', 'ci.yml');
    rerender(<YamlViewer text={'name: Other'} filePath="" />);
    expect(viewer).toHaveBeenLastCalledWith(container.querySelector('#act-yaml'), 'name: Other', 'workflow.yml');
  });
});
