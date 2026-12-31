// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Trials tab: cases are written and saved once, nothing that costs or deletes is done without a yes, the folder is
// always one of the project picked, and the runs and calibrations say what they found.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('./InstructionsProposal', () => ({ InstructionsProposal: () => null }));

import { agent, agentRow, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { callArg, must } from '../../../../testing/must';
import { app } from '../../app/shell/state';
import { agentsData } from './agents-view-state';
import { BLANK_CASE } from '../../../../shared/src/agents-away-trials';
import { editedCase, isCaseUnsaved, openCase } from './trials-reads';
import { TrialsTab } from './TrialsTab';
import { unchecked } from '../../../../testing/stand-in';

let page: FakeApi;
let alert: MockInstance<typeof window.alert>;
let confirm: MockInstance<typeof window.confirm>;

const profile = agent({ id: 'a1', name: 'Reviewer', cli: 'codex' });
const trialCase = (over: Record<string, unknown> = {}) => ({ id: 'c1', profileId: 'a1', createdAt: '', name: 'Cart total', request: 'Fix it', projectId: 'p1', folder: '/work/p1', commit: '0123456789', expectations: [{ kind: 'command', command: 'npm test', minutes: 5 }], ...over });
const overview = (over: Record<string, unknown> = {}) => ({ cases: [], proposal: null, run: null, calibration: null, busyWith: null, ...over });
const folders: Record<string, string[]> = { p1: ['/work/p1', '/work/lib'], p2: ['/work/p2'], p3: [] };

/** `run` inside act, with what it starts on the promises let through. */
const later = (run: () => unknown): Promise<void> =>
  act(async () => {
    run();
    await Promise.resolve();
  });

beforeEach(() => {
  page = fakeApi();
  must(page.api.getAgentTrialFolders).mockImplementation((id) => Promise.resolve(folders[String(id)] ?? { error: 'no' }));
  must(page.api.saveAgentTrial).mockResolvedValue({ ok: true });
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop'), project('p2', 'Tidewater API'), project('p3', 'lantern-infra')] };
  agentsData.set({ status: 'ready', rows: [agentRow({ id: 'a2', name: 'Judge' }), agentRow({ id: 'a3', name: 'Unapproved', approved: false })], error: '' });
  editedCase.set(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = async (data: Record<string, unknown> = {}): Promise<HTMLElement> => {
  must(page.api.getAgentTrials).mockResolvedValue(overview(data));
  let view!: ReturnType<typeof render>;
  await later(() => {
    view = render(<TrialsTab profile={profile} row={undefined} reload={vi.fn()} />);
  });
  return view.container;
};
const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
const change = async (element: Element, value: string): Promise<void> => {
  await later(() => {
    fireEvent.change(element, { target: { value } });
  });
};
const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name });
const field = (label: string | RegExp): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);
const choice = (label: string | RegExp): HTMLSelectElement => screen.getByLabelText<HTMLSelectElement>(label);

describe('the cases', () => {
  test('each says where it starts and how many checks it has, and no more than five can be written', async () => {
    await show({ cases: [trialCase(), trialCase({ id: 'c2', name: 'Two', expectations: [{}, {}] })] });
    expect(screen.getByText('from 01234567 · 1 check')).toBeTruthy();
    expect(screen.getByText('from 01234567 · 2 checks')).toBeTruthy();
    expect(screen.getByText('2 of 5')).toBeTruthy();
    cleanup();
    await show({ cases: Array.from({ length: 5 }, (_, at) => trialCase({ id: `c${at}` })) });
    expect(screen.queryByRole('button', { name: 'New case' })).toBeNull();
  });

  test('one is deleted only after a yes', async () => {
    must(page.api.removeAgentTrial).mockResolvedValue({ ok: true });
    await show({ cases: [trialCase()] });
    confirm.mockReturnValueOnce(false);
    await click(button('Delete'));
    expect(must(page.api.removeAgentTrial)).not.toHaveBeenCalled();
    must(page.api.getAgentTrials).mockResolvedValue(overview());
    await click(button('Delete'));
    expect(confirm).toHaveBeenLastCalledWith('Delete the case “Cart total”?');
    expect(must(page.api.removeAgentTrial)).toHaveBeenCalledWith('c1');
    expect(screen.queryByText('Cart total')).toBeNull();
  });

  test('a case is edited, and left without a question when nothing changed', async () => {
    await show({ cases: [trialCase()] });
    await click(button('Edit'));
    expect(field('Name').value).toBe('Cart total');
    expect(isCaseUnsaved()).toBe(false);
    await click(button('Cancel'));
    expect(confirm).not.toHaveBeenCalled();
    expect(editedCase.get()).toBeNull();
  });

  test('what was written is given up only with a yes, and another case cannot take its place without one', async () => {
    await show();
    await click(button('New case'));
    await change(field('Name'), 'Draft');
    confirm.mockReturnValue(false);
    await click(button('Cancel'));
    expect(field('Name').value).toBe('Draft');
    expect(openCase('a1', BLANK_CASE, BLANK_CASE)).toBe(false);
    expect(confirm).toHaveBeenLastCalledWith('Discard the case you are writing?');
    expect(editedCase.get()?.draft.name).toBe('Draft');
    confirm.mockReturnValue(true);
    await click(button('Cancel'));
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  test('the case of another agent is not shown here', async () => {
    openCase('a2', BLANK_CASE);
    await show();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  test('a case is saved once however often it is sent, then the list is back', async () => {
    let answer: (value: unknown) => void = () => {};
    must(page.api.saveAgentTrial).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const container = await show();
    await click(button('New case'));
    await change(field('Name'), 'Cart');
    await change(field('Request'), 'Fix the total');
    await change(field(/Starts from the commit/), 'main');
    const form = must(container.querySelector('form'));
    await later(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(button('Save case').disabled).toBe(true);
    expect(must(page.api.saveAgentTrial)).toHaveBeenCalledOnce();
    expect(callArg(must(page.api.saveAgentTrial), 0, 1)).toMatchObject({ name: 'Cart', request: 'Fix the total', commit: 'main' });
    await later(() => answer({ ok: true }));
    expect(editedCase.get()).toBeNull();
    expect(button('New case')).toBeTruthy();
  });

  test('a case opened while another is being saved stays open when the answer comes', async () => {
    let answer: (value: unknown) => void = () => {};
    must(page.api.saveAgentTrial).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const container = await show();
    await click(button('New case'));
    await change(field('Name'), 'Cart');
    await later(() => {
      fireEvent.submit(must(container.querySelector('form')));
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await click(button('Cancel'));
    await click(button('New case'));
    await change(field('Name'), 'Basket');
    await later(() => answer({ ok: true }));
    expect(editedCase.get()?.draft.name).toBe('Basket');
    expect(field('Name').value).toBe('Basket');
  });

  test('a case main refuses stays as written and can be sent again', async () => {
    must(page.api.saveAgentTrial).mockResolvedValueOnce({ error: 'The name is empty.' });
    const container = await show({ cases: [trialCase()] });
    await click(button('Edit'));
    await change(field('Name'), 'Changed');
    await later(() => {
      fireEvent.submit(must(container.querySelector('form')));
    });
    expect(alert).toHaveBeenCalledWith('The name is empty.');
    expect(field('Name').value).toBe('Changed');
    expect(isCaseUnsaved()).toBe(true);
    await later(() => {
      fireEvent.submit(must(container.querySelector('form')));
    });
    expect(must(page.api.saveAgentTrial)).toHaveBeenCalledTimes(2);
    expect(editedCase.get()).toBeNull();
  });
});

describe('where a case runs', () => {
  const projects = (): HTMLSelectElement => choice('Project');
  const repositories = (): HTMLSelectElement => choice('Repository');

  test('the first repository of the project picked is taken, and another can be chosen', async () => {
    await show();
    await click(button('New case'));
    // The calibration card has its own two lists, after these.
    const [project1] = screen.getAllByLabelText<HTMLSelectElement>('Project');
    expect(screen.getAllByLabelText<HTMLSelectElement>('Repository')[0]?.disabled).toBe(true);
    await change(must(project1), 'p1');
    expect(editedCase.get()?.draft).toMatchObject({ projectId: 'p1', folder: '/work/p1' });
    await change(must(screen.getAllByLabelText('Repository')[0]), '/work/lib');
    expect(editedCase.get()?.draft.folder).toBe('/work/lib');
  });

  test('a repository of the project left behind never stays with the new one', async () => {
    await show({ cases: [trialCase()] });
    await click(button('Edit'));
    const lists = (): { project: HTMLSelectElement; repository: HTMLSelectElement } => ({ project: must(screen.getAllByLabelText<HTMLSelectElement>('Project')[0]), repository: must(screen.getAllByLabelText<HTMLSelectElement>('Repository')[0]) });
    await change(lists().project, 'p3');
    expect(editedCase.get()?.draft).toMatchObject({ projectId: 'p3', folder: '' });
    expect(lists().repository.disabled).toBe(true);
    await change(lists().project, 'p2');
    expect(editedCase.get()?.draft).toMatchObject({ projectId: 'p2', folder: '/work/p2' });
    await change(lists().project, '');
    expect(editedCase.get()?.draft.folder).toBe('');
  });

  test('folders that cannot be read leave none to pick, and a late answer is dropped', async () => {
    const answers: ((value: unknown) => void)[] = [];
    must(page.api.getAgentTrialFolders).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    await show();
    await change(projects(), 'p1');
    const old = [...answers];
    await change(projects(), 'p2');
    await later(() => {
      for (const answer of old) answer(['/work/p1']);
    });
    expect(repositories().options).toHaveLength(0);
    await later(() => answers.at(-1)?.({ error: 'no' }));
    expect(repositories().disabled).toBe(true);
  });
});

describe('what must be true', () => {
  const list = (): unknown => editedCase.get()?.draft.expectations;
  const checks = (): { kind: string }[] => unchecked(list());

  test('each kind has its own fields, lines are added up to five and removed down to one', async () => {
    await show();
    await click(button('New case'));
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    await change(field('Command'), 'npm test');
    await change(field(/At most/), '7');
    expect(list()).toEqual([{ kind: 'command', command: 'npm test', minutes: 7 }]);
    await change(field('What is checked'), 'present');
    await change(field('Text'), 'ok');
    await change(field('File'), 'src/a.ts');
    expect(list()).toEqual([{ kind: 'present', text: 'ok', file: 'src/a.ts' }]);
    await change(field('What is checked'), 'review');
    await change(field('What the reviewer judges'), 'It is clear');
    const judges = choice(/Judged by/);
    expect([...judges.options].map((option) => option.textContent)).toEqual(['The agent’s own CLI, without its instructions', 'Judge']);
    await change(judges, 'a2');
    expect(list()).toEqual([{ kind: 'review', criteria: 'It is clear', reviewerId: 'a2' }]);
    for (let at = 0; at < 4; at += 1) await click(button('Add another check'));
    expect(screen.queryByRole('button', { name: 'Add another check' })).toBeNull();
    await click(must(screen.getAllByRole('button', { name: 'Remove' })[0]));
    expect(list()).toHaveLength(4);
    expect(checks().every((one) => one.kind === 'present')).toBe(true);
    await change(must(screen.getAllByLabelText('What is checked')[0]), 'command');
    expect(checks()[0]).toEqual({ kind: 'command', command: '', minutes: 5 });
    await change(must(screen.getAllByLabelText('What is checked')[1]), 'nonsense');
    expect(checks()[1]?.kind).toBe('command');
  });
});

describe('the comparison of two versions', () => {
  const plan = { cli: 'codex', model: '', sessions: 4, questions: 2, judges: ['claude', 'codex'], commands: ['npm test'], labels: ['version 2', 'version 3'] };
  const result = (caseId: string, version: string, pass: boolean) => ({ caseId, caseName: `Case ${caseId}`, version, pass, checks: [{ text: `check ${version}`, pass, detail: 'log' }] });
  const run = (over: Record<string, unknown> = {}) => ({ state: 'done', labels: ['version 2', 'version 3'], cases: 1, done: 2, total: 2, error: '', decided: '', results: [result('c1', 'before', false), result('c1', 'after', true)], ...over });

  test('says what it will use and run, and starts only after a yes', async () => {
    must(page.api.planAgentTrials).mockResolvedValue(plan);
    await show({ cases: [trialCase()] });
    confirm.mockReturnValueOnce(false);
    await click(button('Run…'));
    const said = String(callArg(confirm, 0, 0));
    expect(said).toContain('4 coding sessions and 2 questions with no tool (to Claude Code and Codex) on Codex (default model)');
    expect(said).toContain('Axiboard will run, in a copy of the repository:\nnpm test');
    expect(must(page.api.startAgentTrials)).not.toHaveBeenCalled();
    await click(button('Run…'));
    expect(must(page.api.startAgentTrials)).toHaveBeenCalledWith('a1');
  });

  test('a plan with no question and no command says neither, and a refused plan asks nothing', async () => {
    must(page.api.planAgentTrials).mockResolvedValueOnce({ ...plan, model: 'gpt', questions: 0, commands: [] });
    must(page.api.planAgentTrials).mockResolvedValueOnce({ error: 'No case.' });
    await show({ cases: [trialCase()] });
    confirm.mockReturnValue(false);
    await click(button('Run…'));
    const said = String(callArg(confirm, 0, 0));
    expect(said).toContain('4 coding sessions on Codex (gpt)');
    expect(said).not.toContain('will run, in a copy');
    await click(button('Run…'));
    expect(alert).toHaveBeenCalledWith('No case.');
    expect(confirm).toHaveBeenCalledOnce();
  });

  test('cannot start with no case or while another agent runs, and can be stopped by its own', async () => {
    await show();
    expect(button('Run…').disabled).toBe(true);
    cleanup();
    await show({ cases: [trialCase()], busyWith: 'a2' });
    expect(button('Run…').disabled).toBe(true);
    expect(button('Run…').title).toBe('Another agent’s trials are running.');
    cleanup();
    must(page.api.stopAgentTrials).mockResolvedValue({ ok: true });
    await show({ busyWith: 'a1', run: run({ state: 'running', done: 1, results: [] }), proposal: { at: 'x' } });
    expect(screen.getByText('today’s instructions and the proposal')).toBeTruthy();
    expect(screen.getAllByRole('status')[0]?.textContent).toBe('Running · 1 of 2 sessions');
    await click(button('Stop'));
    expect(must(page.api.stopAgentTrials)).toHaveBeenCalled();
  });

  test('a finished run shows the score and the checks, and is adopted or discarded', async () => {
    must(page.api.decideAgentTrials).mockResolvedValue({ ok: true });
    await show({ run: run() });
    const status = must(screen.getAllByRole('status')[0]).textContent;
    expect(status).toContain('from 0/1 to 1/1');
    expect(status).toContain('(version 2 passed 0, version 3 passed 1)');
    expect(screen.getByText('before: failed')).toBeTruthy();
    expect(screen.getByText('after · passed · check after')).toBeTruthy();
    await click(button('Adopt version 3'));
    expect(must(page.api.decideAgentTrials)).toHaveBeenLastCalledWith('a1', true);
    await click(button('Discard it, keep version 2'));
    expect(must(page.api.decideAgentTrials)).toHaveBeenLastCalledWith('a1', false);
  });

  test('a run that stopped or failed says so and offers no decision, a decided one says which', async () => {
    await show({ run: run({ state: 'failed', error: 'The CLI is gone.' }) });
    expect(screen.getByText('The CLI is gone.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Adopt/ })).toBeNull();
    cleanup();
    await show({ run: run({ state: 'cancelled' }) });
    expect(must(screen.getAllByRole('status')[0]).textContent).toBe('Stopped');
    cleanup();
    await show({ run: run({ decided: 'adopted' }) });
    expect(screen.getByText('Adopted.')).toBeTruthy();
    cleanup();
    await show({ run: run({ decided: 'discarded' }) });
    expect(screen.getByText('Discarded.')).toBeTruthy();
  });
});

describe('the calibration of a reviewer', () => {
  const plan = { cli: 'codex', model: 'gpt', questions: 10 };
  const pickProject = async (): Promise<void> => change(field('Project'), 'p1');

  test('needs a repository, says what it sends and starts only after a yes', async () => {
    must(page.api.planAgentCalibration).mockResolvedValue(plan);
    await show();
    expect(button('Calibrate…').disabled).toBe(true);
    await pickProject();
    await change(field('Repository'), '/work/lib');
    confirm.mockReturnValueOnce(false);
    await click(button('Calibrate…'));
    expect(callArg(confirm, 0, 0)).toContain('10 questions with no tool on Codex (gpt)');
    expect(must(page.api.startAgentCalibration)).not.toHaveBeenCalled();
    await click(button('Calibrate…'));
    expect(must(page.api.startAgentCalibration)).toHaveBeenCalledWith('a1', 'p1', '/work/lib');
  });

  test('a refused plan starts nothing, and a default model is named as such', async () => {
    must(page.api.planAgentCalibration)
      .mockResolvedValueOnce({ error: 'No diff.' })
      .mockResolvedValueOnce({ ...plan, model: '' });
    await show();
    await pickProject();
    await click(button('Calibrate…'));
    expect(alert).toHaveBeenCalledWith('No diff.');
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockReturnValue(false);
    await click(button('Calibrate…'));
    expect(callArg(confirm, 0, 0)).toContain('(default model)');
  });

  test('while it runs it says how far it is and can be stopped', async () => {
    must(page.api.stopAgentTrials).mockResolvedValue({ ok: true });
    await show({ busyWith: 'a1', calibration: { state: 'running', done: 3, total: 10, rows: [] } });
    expect(screen.getByText('Running · 3 of 10 questions')).toBeTruthy();
    await click(must(screen.getAllByRole('button', { name: 'Stop' }).at(-1)));
    expect(must(page.api.stopAgentTrials)).toHaveBeenCalled();
  });

  test('the result counts what was found, false alarms and unread answers, row by row', async () => {
    const row = (commit: string, over: Record<string, unknown>) => ({ commit, subject: `S${commit}`, planted: null, verdict: 'pass', found: false, note: '', ...over });
    const planted = { file: 'a.ts', line: 3, what: 'off by one' };
    const container = await show({
      calibration: { state: 'done', error: '', rows: [row('1', { planted, found: true, note: 'seen' }), row('2', { planted }), row('3', { verdict: 'issues' }), row('4', { verdict: 'cannot check' })] },
    });
    const text = container.textContent;
    expect(text).toContain('Found 1 of 2 planted errors, 1 false alarms on 2 clean diffs.');
    expect(text).toContain('1 answers could not be read.');
    expect(text).not.toContain('did not finish');
    for (const part of ['S1 · off by one: found', 'S2 · off by one: missed', 'S3 · clean: false alarm', 'S4 · clean: cannot check', 'Planted in a.ts:3', 'No finding.']) expect(text).toContain(part);
  });

  test('one that did not finish says so, with its error', async () => {
    const container = await show({ calibration: { state: 'failed', error: 'Out of quota.', rows: [] } });
    expect(container.textContent).toContain('The calibration did not finish.');
    expect(container.textContent).toContain('Out of quota.');
    expect(container.textContent).not.toContain('could not be read');
  });
});
