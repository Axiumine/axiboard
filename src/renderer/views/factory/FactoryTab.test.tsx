// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FactoryState } from '../../../common/factory/types';
import type { PProject } from '../projects/types';
import { makeJob } from './factory.scenarios';
import { FactoryTab } from './FactoryTab';
import { forgetWantedJob, wantJob } from './pending-job';
import { installApi, restoreApi, settingsOf, stateOf } from './panels.scenarios';
import { resetTabState } from './tab-state';

const consent = vi.hoisted(() => vi.fn());
const picker = vi.hoisted(() => vi.fn());
vi.mock('./ConsentDialog', () => ({ showConsentDialog: consent }));
vi.mock('./QueuePicker', () => ({ showQueuePicker: picker }));
const inFront = vi.hoisted(() => vi.fn());
vi.mock('./page-deps', () => ({ factoryInFront: inFront }));

const project = { id: 'p1', name: 'Shop', root: '/work', sessions: [], folders: [{ path: '/work/app' }, { path: '/work/docs' }] } as PProject;

type Listener = (projectId: string) => void;
let listener: Listener | null = null;
let body: HTMLElement;

const enabled = (over: Partial<FactoryState> = {}, settings = {}): FactoryState => stateOf(over, { enabled: true, ...settings });

const GIT = { ok: true, byPath: { '/work/app': { git: true }, '/work/docs': { git: false } } };

function setup(answers: unknown[], git: Promise<unknown> = Promise.resolve(GIT), factoryAction = vi.fn().mockResolvedValue({ ok: true })) {
  const getFactoryState = vi.fn();
  for (const answer of answers) getFactoryState.mockResolvedValueOnce(answer);
  getFactoryState.mockResolvedValue(answers.at(-1));
  const api = {
    getFactoryState,
    onFactoryChanged: vi.fn((callback: Listener) => { listener = callback; return () => { listener = null; }; }),
    readFactoryJobFile: vi.fn().mockResolvedValue({ names: [], text: null }),
    getProjectGitStatus: vi.fn().mockReturnValue(git),
    saveFactorySettings: vi.fn(),
    factoryAction,
  };
  installApi(api);
  const view = render(<FactoryTab project={project} body={body} />);
  return { api, view };
}

const issueLabel = (): string => screen.getByLabelText<HTMLInputElement>('Issue label').value;
const changed = (projectId: string): void => { act(() => { listener?.(projectId); }); };

beforeEach(() => {
  inFront.mockReset().mockReturnValue(true);
  body = document.createElement('div');
  document.body.append(body);
});

afterEach(() => {
  resetTabState();
  restoreApi();
  listener = null;
  body.remove();
  vi.clearAllMocks();
});

describe('before the factory is enabled', () => {
  test('says what the factory does, and its button opens the consent dialog', async () => {
    setup([stateOf()]);
    expect(screen.getByText('Loading the factory...')).toBeTruthy();
    expect(await screen.findByText(/from intake to a pull request, alone/)).toBeTruthy();
    fireEvent.click(screen.getByText('Enable the factory...'));
    expect(consent).toHaveBeenCalledWith({ projectId: 'p1', projectName: 'Shop', what: 'enable' });
    expect(screen.queryByText('Run the queue')).toBeNull();
  });
});

describe('when the state cannot be read', () => {
  test('an error answer shows the error, and Try again loads the state again', async () => {
    const { api } = setup([{ error: 'The engine is down' }, enabled()]);
    expect(await screen.findByText(/The engine is down/)).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    expect(screen.getByText('Loading the factory...')).toBeTruthy();
    expect(await screen.findByText('Run the queue')).toBeTruthy();
    expect(api.getFactoryState).toHaveBeenCalledTimes(2);
  });

  test('a call that throws shows its message', async () => {
    const { api } = setup([{ error: 'x' }]);
    api.getFactoryState.mockReset();
    api.getFactoryState.mockRejectedValue(new Error('No answer'));
    fireEvent.click(await screen.findByText('Try again'));
    expect(await screen.findByText(/No answer/)).toBeTruthy();
  });

  test('an empty answer (a window that answers nothing) shows an error too', async () => {
    setup([undefined]);
    expect(await screen.findByText(/did not answer/)).toBeTruthy();
  });

  test('a window without the factory says so', async () => {
    installApi({});
    render(<FactoryTab project={project} body={body} />);
    expect(await screen.findByText(/not available here/)).toBeTruthy();
  });
});

describe('the enabled factory', () => {
  test('shows the run bar with its autonomy, and the board', async () => {
    setup([enabled({ jobs: [makeJob({ item: { key: 'todo:1', source: 'todo', id: '1', title: 'Export CSV', body: '', provenance: { trusted: true } } })] })]);
    expect(await screen.findByText('Run the queue')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Autonomy' })).toBeTruthy();
    expect(screen.queryByText('Autopilot')).toBeNull();
    expect(screen.getByText('Export CSV')).toBeTruthy();
    expect(screen.queryByText('Needs you')).toBeNull();
  });

  test('a queued job says it waits for the daily limit once the day\'s jobs are used up', async () => {
    setup([enabled({ jobs: [makeJob({ stage: 'queued' })], startedToday: 2 }, { dailyJobs: 2 })]);
    expect(await screen.findByText('Waiting: the daily limit of 2 jobs is reached')).toBeTruthy();
  });

  test('the run bar opens the queue picker with the marks and the level', async () => {
    let known: ((answer: unknown) => void) | undefined;
    const git = new Promise<unknown>((resolve) => { known = resolve; });
    const { api } = setup([enabled({ marks: ['todo:1'], mergedCount: 4 }, { level: 'spec' })], git);
    fireEvent.click(await screen.findByText('Run the queue'));
    await waitFor(() => expect(api.getProjectGitStatus).toHaveBeenCalled());
    known?.(GIT);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByText('Run one item...'));
    expect(picker.mock.calls).toEqual([
      [{ projectId: 'p1', mode: 'queue', marks: ['todo:1'], level: 'spec', folders: [], jobs: [], mergedCount: 4 }],
      [{ projectId: 'p1', mode: 'one', marks: ['todo:1'], level: 'spec', folders: ['/work/app'], jobs: [], mergedCount: 4 }],
    ]);
  });

  test('the run bar opens the dialog of the level chosen, with the project\'s name', async () => {
    setup([enabled({ mergedCount: 10 }, { level: 'pr', autopilot: false })]);
    fireEvent.click(await screen.findByRole('combobox', { name: 'Autonomy' }));
    fireEvent.click(screen.getByRole('option', { name: /L3 With merge/ }));
    expect(screen.getByRole('dialog', { name: 'L3 With merge — Shop' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
  });

  test('a state that does not count merged jobs opens the picker with none counted', async () => {
    setup([enabled({}, { level: 'pr' })]);
    fireEvent.click(await screen.findByText('Run the queue'));
    expect(picker.mock.calls[0]?.[0]).toMatchObject({ mode: 'queue', mergedCount: 0 });
  });

  test('the body carries the tab class while it is shown', () => {
    const { view } = setup([enabled()]);
    expect(body.classList.contains('fx-body')).toBe(true);
    view.unmount();
    expect(body.classList.contains('fx-body')).toBe(false);
  });
});

describe('a change of the factory', () => {
  test('reads the state again for this project only', async () => {
    const { api } = setup([enabled(), enabled({ jobs: [makeJob()] })]);
    await screen.findByText('Run the queue');
    changed('other');
    expect(api.getFactoryState).toHaveBeenCalledTimes(1);
    changed('p1');
    expect(await screen.findByText('Export CSV')).toBeTruthy();
    expect(api.getFactoryState).toHaveBeenCalledTimes(2);
  });

  test('keeps the open job by id across a reload, and closes it', async () => {
    setup([enabled({ jobs: [makeJob()] }), enabled({ jobs: [makeJob({ stage: 'review' })] })]);
    fireEvent.click(await screen.findByText('Export CSV'));
    expect(screen.getByRole('complementary')).toBeTruthy();
    changed('p1');
    await waitFor(() => expect(screen.getAllByText('Review').length).toBeGreaterThan(1));
    expect(screen.getByRole('complementary')).toBeTruthy();
    fireEvent.click(screen.getByText('Close'));
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  test('the drawer goes when its job is gone', async () => {
    setup([enabled({ jobs: [makeJob()] }), enabled()]);
    fireEvent.click(await screen.findByText('Export CSV'));
    changed('p1');
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
  });

  test('a job that needs the user is in the inbox, and Open opens its drawer', async () => {
    setup([enabled({ jobs: [makeJob({ stage: 'needs-info', question: 'Include archived?' })] })]);
    expect(await screen.findByText('Include archived?')).toBeTruthy();
    fireEvent.click(screen.getByText('Open'));
    expect(screen.getByRole('complementary')).toBeTruthy();
  });
});

describe('the settings', () => {
  test('the toggle shows the panel for the git folders, and hides it again', async () => {
    const { api } = setup([enabled({ mergedCount: 12 })]);
    fireEvent.click(await screen.findByText('Settings'));
    expect(await screen.findByLabelText('Issue label')).toBeTruthy();
    expect(api.getProjectGitStatus).toHaveBeenCalledWith('p1', {});
    expect(screen.getByRole('heading', { name: '/work/app' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '/work/docs' })).toBeNull();
    fireEvent.click(screen.getByText('Settings'));
    expect(screen.queryByLabelText('Issue label')).toBeNull();
  });

  test('hands the panel what the engine found: the default folder and each folder\'s base branch and check command', async () => {
    const folders = [{ path: '/work/app', baseBranch: 'trunk', baseAuto: true, checkCommand: 'npm test', checkAuto: true, submodules: false }];
    setup([enabled({ defaultFolder: '/work/app', folders })]);
    fireEvent.click(await screen.findByText('Settings'));
    expect(await screen.findByText('Automatic: /work/app')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Base branch').placeholder).toBe('trunk');
  });

  test('hands the panel what this computer has of each provider', async () => {
    const providers = { codex: { available: true, version: '0.9.1', auth: 'chatgpt', supported: true }, opencode: { available: false, version: null }, openrouterKey: true };
    setup([enabled({ providers } as Partial<FactoryState>, { opencodeOffered: true })]);
    fireEvent.click(await screen.findByText('Settings'));
    expect(await screen.findByText('Codex 0.9.1, logged in with a ChatGPT plan.')).toBeTruthy();
    expect(screen.getByText('Not installed on this computer.')).toBeTruthy();
  });

  test('says the folders are loading until they are known', async () => {
    const { api } = setup([enabled()]);
    api.getProjectGitStatus.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(await screen.findByText('Settings'));
    expect(screen.getByText('Loading the folders...')).toBeTruthy();
  });

  test('keeps what the user typed when the engine changes its own fields, and follows the stored settings for the rest', async () => {
    setup([enabled({}, { issueLabel: 'factory' }), enabled({}, { issueLabel: 'factory', failedInARow: 2, concurrency: 2 })]);
    fireEvent.click(await screen.findByText('Settings'));
    fireEvent.change(await screen.findByLabelText('Issue label'), { target: { value: 'typed' } });
    changed('p1');
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Concurrency').value).toBe('2'));
    expect(issueLabel()).toBe('typed');
  });

  test('a save is not wiped by the state that comes after it', async () => {
    const { api } = setup([enabled({}, { issueLabel: 'factory' }), enabled({}, { issueLabel: 'typed' })]);
    api.saveFactorySettings.mockResolvedValue({ settings: settingsOf({ enabled: true, issueLabel: 'typed' }) });
    fireEvent.click(await screen.findByText('Settings'));
    fireEvent.change(await screen.findByLabelText('Issue label'), { target: { value: 'typed' } });
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText('Saved')).toBeTruthy();
    changed('p1');
    await waitFor(() => expect(api.getFactoryState).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(issueLabel()).toBe('typed');
  });

  test('keeps the panel while the same settings come again', async () => {
    setup([enabled({}, { issueLabel: 'factory' })]);
    fireEvent.click(await screen.findByText('Settings'));
    fireEvent.change(await screen.findByLabelText('Issue label'), { target: { value: 'typed' } });
    changed('p1');
    await screen.findByText('Run the queue');
    expect(issueLabel()).toBe('typed');
  });
});

describe('the tab drawn again', () => {
  const jobs = [makeJob(), makeJob({ id: '002-dark', seq: 2, item: { key: 'todo:2', source: 'todo', id: '2', title: 'Dark theme', body: '', provenance: { trusted: true } } })];

  test('the open job, its half-typed reason, the open settings with their draft and the typed question are still there', async () => {
    const first = setup([enabled({ jobs })]);
    fireEvent.click(await screen.findByText('Export CSV'));
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Why reject it?' }), { target: { value: 'wrong approach' } });
    fireEvent.click(screen.getByText('Settings'));
    fireEvent.change(await screen.findByLabelText('Issue label'), { target: { value: 'typed' } });
    fireEvent.change(screen.getByPlaceholderText('Ask the factory...'), { target: { value: 'What waits?' } });
    first.view.unmount();
    setup([enabled({ jobs })]);
    expect(await screen.findByRole('complementary')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Why reject it?' })).toHaveValue('wrong approach');
    expect(await screen.findByLabelText('Issue label')).toHaveValue('typed');
    expect(screen.getByPlaceholderText('Ask the factory...')).toHaveValue('What waits?');
  });

  test('closing the drawer and the settings is kept too', async () => {
    const first = setup([enabled({ jobs })]);
    fireEvent.click(await screen.findByText('Export CSV'));
    fireEvent.click(screen.getByText('Close'));
    first.view.unmount();
    setup([enabled({ jobs })]);
    await screen.findByText('Run the queue');
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByLabelText('Issue label')).toBeNull();
  });

  test('another job in the drawer starts clean: its composer is closed and nothing typed for the first one is sent to it', async () => {
    setup([enabled({ jobs })]);
    fireEvent.click(await screen.findByText('Export CSV'));
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Why reject it?' }), { target: { value: 'wrong approach' } });
    fireEvent.click(screen.getByText('Dark theme'));
    expect(screen.getByRole('heading', { name: 'Dark theme' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Why reject it?' })).toBeNull();
  });
});

describe('what the tab adds to the board', () => {
  test('the report shows when the state has one, and Got it tells the engine', async () => {
    const report = { since: '2026-12-18T08:00:00.000Z', merged: [{ jobId: 'a', title: 'Export CSV' }], prReady: [], needsYou: [], stopped: [], decided: [] };
    const { api } = setup([enabled({ report })]);
    expect(await screen.findByText('While you were away')).toBeTruthy();
    expect(screen.getByText('Export CSV')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(screen.queryByText('While you were away')).toBeNull());
    expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'seen' });
  });

  test('the report of the first load stays as it was while the user watches, and is marked seen at once and at each change', async () => {
    const report = { since: '2026-12-18T08:00:00.000Z', merged: [{ jobId: 'a', title: 'Export CSV' }], prReady: [], needsYou: [], stopped: [], decided: [] };
    const later = { ...report, merged: [{ jobId: 'z', title: 'Later job' }] };
    const { api } = setup([enabled({ report }), enabled(), enabled({ report: later }), enabled()]);
    expect(await screen.findByText('While you were away')).toBeTruthy();
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledTimes(1));
    expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'seen' });
    changed('p1');
    await screen.findByText('Run the queue');
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('Export CSV')).toBeTruthy();
    expect(api.factoryAction).toHaveBeenCalledTimes(1);
    changed('p1');
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Later job')).toBeNull();
    expect(screen.getByText('Export CSV')).toBeTruthy();
    changed('p1');
    await act(async () => { await Promise.resolve(); });
    expect(api.factoryAction).toHaveBeenCalledTimes(2);
  });

  test('a tab left behind another marks nothing seen, and does when it comes in front again', async () => {
    const report = { since: '2026-12-18T08:00:00.000Z', merged: [{ jobId: 'a', title: 'Export CSV' }], prReady: [], needsYou: [], stopped: [], decided: [] };
    inFront.mockReturnValue(false);
    const { api } = setup([enabled({ report }), enabled({ report })]);
    expect(await screen.findByText('While you were away')).toBeTruthy();
    changed('p1');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(inFront).toHaveBeenCalledWith('p1', body);
    expect(api.factoryAction).not.toHaveBeenCalled();
    inFront.mockReturnValue(true);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve(); });
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'seen' }));
    expect(api.factoryAction).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Export CSV')).toBeTruthy();
  });

  test('a report that arrives while the card was dismissed does not come back, and a failed seen call is ignored', async () => {
    const report = { since: '2026-12-18T08:00:00.000Z', merged: [{ jobId: 'a', title: 'Export CSV' }], prReady: [], needsYou: [], stopped: [], decided: [] };
    const { api } = setup([enabled({ report }), enabled({ report: { ...report, merged: [{ jobId: 'z', title: 'Later job' }] } })], Promise.resolve(GIT), vi.fn().mockRejectedValue(new Error('down')));
    expect(await screen.findByText('Export CSV')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalled());
    expect(screen.getByText('Export CSV')).toBeTruthy();
    api.factoryAction.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(screen.queryByText('While you were away')).toBeNull());
    changed('p1');
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByText('While you were away')).toBeNull();
    expect(screen.queryByText('Later job')).toBeNull();
  });

  test('the snapshot survives the page drawing the tab again, and a new report replaces it', async () => {
    const report = { since: '2026-12-18T08:00:00.000Z', merged: [{ jobId: 'a', title: 'Export CSV' }], prReady: [], needsYou: [], stopped: [], decided: [] };
    const { view } = setup([enabled({ report })]);
    expect(await screen.findByText('Export CSV')).toBeTruthy();
    view.unmount();
    setup([enabled()]);
    expect(await screen.findByText('Export CSV')).toBeTruthy();
    document.body.innerHTML = '';
    setup([enabled({ report: { ...report, merged: [{ jobId: 'n', title: 'Newer job' }] } })]);
    expect(await screen.findByText('Newer job')).toBeTruthy();
    expect(screen.queryByText('Export CSV')).toBeNull();
  });

  test('the report names the jobs of a folder without GitHub as ready for you, not as pull requests', async () => {
    const report = { since: '2026-12-18T08:00:00.000Z', merged: [], prReady: [{ jobId: makeJob().id, title: 'Export CSV' }], needsYou: [], stopped: [], decided: [] };
    setup([enabled({ report, jobs: [makeJob({ stage: 'pr-ready' })] })]);
    expect(await screen.findByText('While you were away')).toBeTruthy();
    const report$ = screen.getByRole('region', { name: 'While you were away' });
    expect(report$.querySelector('.fx-report-head')?.textContent).toBe('Ready for you 1');
  });

  test('no report, no card; Ask the factory is always there', async () => {
    setup([enabled()]);
    await screen.findByText('Run the queue');
    expect(screen.queryByText('While you were away')).toBeNull();
    expect(screen.getByPlaceholderText('Ask the factory...')).toBeTruthy();
  });

  test('a job a pull request asked for opens its panel at once, once', async () => {
    wantJob('p1', makeJob().id);
    const { view } = setup([enabled({ jobs: [makeJob()] })]);
    expect(await screen.findByRole('complementary')).toBeTruthy();
    fireEvent.click(screen.getByText('Close'));
    view.unmount();
    setup([enabled({ jobs: [makeJob()] })]);
    await screen.findByText('Run the queue');
    expect(screen.queryByRole('complementary')).toBeNull();
    forgetWantedJob('p1');
  });
});
