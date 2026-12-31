// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The instructions of an agent: what is typed is never lost by leaving, saving while typing or a change made elsewhere;
// the history, the proposal that waits, and what asks before an editor or the page is left.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('../../editor/MergeView', () => ({ MergeView: (props: { original: string; modified: string }) => <pre data-merge>{`${props.original}>${props.modified}`}</pre> }));
vi.mock('../plans/controller', () => ({ hideAllViewers: vi.fn() }));
vi.mock('../sidebar/reveal', () => ({ withReveal: vi.fn((_: string, fn: unknown) => fn) }));

import { wireAgents } from '../../app/wire/agents';
import { agent, agentRow, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { setNoteScreen } from '../../app/nav/note-screen';
import { sessionMap } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { openAgentPage, pickAgent, showAgentPage, showAgentsList } from './agents-page';
import { agentTabId, agentsData, selectedAgentId } from './agents-view-state';
import { exactTextOf } from './ContextPreview';
import { DRAFTS_KEY, drafts, leaveDraft, loadDrafts, saveDraft, setDraft } from './instructions-draft';
import { InstructionsTab } from './InstructionsTab';
import { leaveEditors, useUnsaved } from './unsaved-editors';

wireAgents();

let page: FakeApi;
let alert: MockInstance;
let confirm: MockInstance;

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  drafts.set(new Map());
  localStorage.clear();
  agentsData.set({ status: 'ready', rows: [agentRow()], error: '' });
  selectedAgentId.set(null);
  agentTabId.set('overview');
  exactTextOf.set(null);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
});

afterEach(() => {
  cleanup();
  sessionMap().clear();
  document.body.innerHTML = '';
});

const reload = vi.fn();
const tab = (over: Parameters<typeof agent>[0] = {}) => <InstructionsTab profile={agent(over)} row={undefined} reload={reload} />;
const area = (): HTMLTextAreaElement => screen.getByLabelText('Instructions');
const type = (text: string): void => {
  fireEvent.change(area(), { target: { value: text } });
};
const press = async (name: string | RegExp): Promise<void> => {
  await act(() => {
    fireEvent.click(screen.getByRole('button', { name }));
    return Promise.resolve();
  });
};
const state = (): string => must(document.querySelector('.agp-save-state')?.textContent);
const saved = (text: string): string => must(drafts.get().get('a1'), text).text;

test('typing makes a draft that is kept on disk, and typing the saved text again drops it', () => {
  render(tab());
  expect(state()).toBe('Saved · version 3');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  type('Be careful. Always.');
  expect(state()).toBe('Unsaved changes');
  expect(JSON.parse(must(localStorage.getItem(DRAFTS_KEY)))).toEqual({ a1: { text: 'Be careful. Always.', base: 'Be careful.' } });
  type('Be careful.');
  expect(state()).toBe('Saved · version 3');
  expect(drafts.get().size).toBe(0);
});

test('a draft survives the window closing; what is not a draft on disk is left out', () => {
  localStorage.setItem(DRAFTS_KEY, JSON.stringify({ a1: { text: 't', base: 'b' }, a2: { text: 1, base: 'b' }, a3: null, a4: { text: 't' }, a5: 'x', a6: { base: 'b' }, a7: { text: 't', base: 2 } }));
  loadDrafts();
  expect([...drafts.get().keys()]).toEqual(['a1']);
  for (const broken of ['{', 'null', '3']) {
    localStorage.setItem(DRAFTS_KEY, broken);
    loadDrafts();
    expect(drafts.get().size).toBe(0);
  }
});

test('Discard shows the saved text again', async () => {
  render(tab());
  type('other');
  await press('Discard');
  expect(area().value).toBe('Be careful.');
});

test('Save and Cmd or Ctrl+S send the draft and drop it; other keys do nothing', async () => {
  must(page.api.updateAgentProfile).mockResolvedValue(agent());
  render(tab());
  type('one');
  await press('Save');
  expect(page.api.updateAgentProfile).toHaveBeenLastCalledWith('a1', { instructions: 'one' });
  expect(drafts.get().size).toBe(0);
  type('two');
  fireEvent.keyDown(area(), { key: 'x', metaKey: true });
  fireEvent.keyDown(area(), { key: 's' });
  expect(page.api.updateAgentProfile).toHaveBeenCalledTimes(1);
  await act(() => Promise.resolve(fireEvent.keyDown(area(), { key: 's', metaKey: true })));
  expect(page.api.updateAgentProfile).toHaveBeenLastCalledWith('a1', { instructions: 'two' });
  type('three');
  await act(() => Promise.resolve(fireEvent.keyDown(area(), { key: 's', ctrlKey: true })));
  expect(page.api.updateAgentProfile).toHaveBeenLastCalledWith('a1', { instructions: 'three' });
});

test.each([
  ['refused', () => Promise.resolve({ error: 'Too long.' }), 'Too long.'],
  ['failed', () => Promise.reject(new Error('locked')), 'locked'],
])('a %s save keeps the draft and says why', async (_, answer, why) => {
  must(page.api.updateAgentProfile).mockImplementation(answer);
  setDraft('a1', 'mine', 'Be careful.');
  expect(await saveDraft('a1')).toBe(false);
  expect(alert).toHaveBeenCalledWith(`The instructions are not saved.\n${why}`);
  expect(saved('kept')).toBe('mine');
});

test('what is typed while a save is under way stays a draft, over what was saved', async () => {
  let answer: (value: unknown) => void = () => {};
  must(page.api.updateAgentProfile).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  setDraft('a1', 'first', 'old');
  const saving = saveDraft('a1');
  setDraft('a1', 'first and more', 'old');
  answer({});
  expect(await saving).toBe(true);
  expect(drafts.get().get('a1')).toEqual({ text: 'first and more', base: 'first' });
});

test('the saved text written again while another is being saved is kept, over what gets saved', async () => {
  let answer: (value: unknown) => void = () => {};
  must(page.api.updateAgentProfile).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  setDraft('a1', 'first', 'old');
  const saving = saveDraft('a1');
  setDraft('a1', 'old', 'old');
  answer({});
  expect(await saving).toBe(true);
  expect(drafts.get().get('a1')).toEqual({ text: 'old', base: 'first' });
});

test('the saved text written again while a save that is refused is tried leaves no draft', async () => {
  let answer: (value: unknown) => void = () => {};
  must(page.api.updateAgentProfile).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  setDraft('a1', 'first', 'old');
  const saving = saveDraft('a1');
  setDraft('a1', 'old', 'old');
  answer({ error: 'no' });
  expect(await saving).toBe(false);
  expect(drafts.get().size).toBe(0);
});

test('a draft given up while it was being saved stays given up, and saving none is done at once', async () => {
  let answer: (value: unknown) => void = () => {};
  must(page.api.updateAgentProfile).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  setDraft('a1', 'x', 'old');
  const saving = saveDraft('a1');
  drafts.set(new Map());
  answer({});
  expect(await saving).toBe(true);
  expect(drafts.get().size).toBe(0);
  expect(await saveDraft('a1')).toBe(true);
  expect(page.api.updateAgentProfile).toHaveBeenCalledTimes(1);
});

test('a draft begun on an older text warns that Save replaces the newer one', () => {
  setDraft('a1', 'mine', 'older text');
  render(tab());
  expect(screen.getByRole('alert')).toHaveTextContent('The saved instructions changed after you began');
});

test('Try it first keeps the text as a proposal; a refusal keeps the draft', async () => {
  must(page.api.proposeAgentInstructions).mockResolvedValueOnce({ error: 'No trials.' }).mockResolvedValue({});
  render(tab());
  type('try me');
  await press('Try it first');
  expect(saved('kept')).toBe('try me');
  await press('Try it first');
  expect(page.api.proposeAgentInstructions).toHaveBeenLastCalledWith('a1', 'try me');
  expect(drafts.get().size).toBe(0);
});

test('See the exact text opens the panel beside, and again closes it', async () => {
  must(page.api.getAgentContext).mockResolvedValue({ text: 'the whole text' });
  render(tab());
  await press('See the exact text');
  expect(screen.getByRole('complementary', { name: 'The exact text' })).toHaveTextContent('the whole text');
  await press('See the exact text');
  expect(screen.queryByRole('complementary')).toBeNull();
});

const revisions = [
  { revision: 3, instructions: 'now', at: '2026-01-03T00:00:00.000Z', by: 'user' },
  { revision: 2, instructions: '', at: '2026-01-02T00:00:00.000Z', by: 'user' },
  { revision: 1, instructions: 'first words', at: 'not a date', by: 'user' },
];
const version = (number: number): HTMLElement => must(document.querySelector<HTMLElement>(`[data-revision="${number}"] .agp-version-name`));

test('History lists the versions, shows one at a time, and offers to restore only an older one', async () => {
  must(page.api.getAgentRevisions).mockResolvedValue(revisions);
  render(tab());
  await press('History');
  expect(version(3)).toHaveTextContent('· current');
  fireEvent.click(version(3));
  expect(screen.queryByRole('button', { name: 'Restore this version' })).toBeNull();
  fireEvent.click(version(2));
  expect(document.querySelector('.agp-version-text')).toHaveTextContent('Empty.');
  expect(screen.getByRole('button', { name: 'Restore this version' })).toBeInTheDocument();
  fireEvent.click(version(2));
  expect(document.querySelector('.agp-version-text')).toBeNull();
  await press('History');
  expect(screen.queryByLabelText('History')).toBeNull();
});

test.each([
  ['an error answer', () => Promise.resolve({ error: 'x' }), 'No answer'],
  ['a failure', () => Promise.reject(new Error('gone')), 'gone'],
])('History says why on %s', async (_, answer, why) => {
  must(page.api.getAgentRevisions).mockImplementation(answer);
  render(tab());
  await press('History');
  expect(screen.getByLabelText('History')).toHaveTextContent(why);
});

test('History says it is loading, and an answer after it closed is dropped', async () => {
  const answers: ((value: unknown) => void)[] = [];
  must(page.api.getAgentRevisions).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  render(tab());
  await press('History');
  expect(screen.getByLabelText('History')).toHaveTextContent('Loading…');
  await press('History');
  await act(() => {
    must(answers[0])(revisions);
    return Promise.resolve();
  });
  expect(screen.queryByLabelText('History')).toBeNull();
});

async function restoreFirst(): Promise<void> {
  render(tab());
  await press('History');
  fireEvent.click(version(1));
  await press('Restore this version');
}

test('restoring puts the version back, drops the draft after a yes and reads the profile again', async () => {
  must(page.api.getAgentRevisions).mockResolvedValue(revisions);
  must(page.api.restoreAgentRevision).mockResolvedValue({});
  setDraft('a1', 'mine', 'Be careful.');
  await restoreFirst();
  expect(confirm).toHaveBeenCalledWith('Put version 1 back and give up the changes you have not saved?');
  expect(page.api.restoreAgentRevision).toHaveBeenCalledWith('a1', 1);
  expect(drafts.get().size).toBe(0);
  expect(reload).toHaveBeenCalled();
});

test('a restore the user gives up keeps the draft and restores nothing', async () => {
  must(page.api.getAgentRevisions).mockResolvedValue(revisions);
  confirm.mockReturnValue(false);
  setDraft('a1', 'mine', 'Be careful.');
  await restoreFirst();
  expect(page.api.restoreAgentRevision).not.toHaveBeenCalled();
  expect(saved('kept')).toBe('mine');
});

test('a restore main refuses is told and reads nothing again', async () => {
  must(page.api.getAgentRevisions).mockResolvedValue(revisions);
  must(page.api.restoreAgentRevision).mockResolvedValue({ error: 'No such version.' });
  await restoreFirst();
  expect(alert).toHaveBeenCalledWith('No such version.');
  expect(reload).not.toHaveBeenCalled();
});

const trials = (over: Record<string, unknown>) => ({ cases: [], proposal: null, run: null, calibration: null, busyWith: null, ...over });
const proposal = { instructions: 'new words', at: '2026-01-05', sourceSessionId: null };

test('a change that waits shows its difference, and Accept and Discard decide it', async () => {
  must(page.api.getAgentTrials).mockResolvedValue(trials({ proposal }));
  must(page.api.decideAgentProposal).mockResolvedValue({});
  selectedAgentId.set('a1');
  render(tab());
  await act(async () => {});
  expect(document.querySelector('[data-merge]')).toHaveTextContent('Be careful.>new words');
  expect(document.querySelector('[data-instructions-proposal]')).toHaveTextContent('yours, to try first');
  expect(document.querySelector('[data-instructions-proposal]')).toHaveTextContent('Not tried yet.');
  await act(() => Promise.resolve(fireEvent.click(must(document.querySelector('.agp-accept')))));
  await act(() => Promise.resolve(fireEvent.click(must(document.querySelector('[data-instructions-proposal] .agp-discard')))));
  expect(vi.mocked(must(page.api.decideAgentProposal)).mock.calls).toEqual([
    ['a1', true],
    ['a1', false],
  ]);
  await press('Trials');
  expect(agentTabId.get()).toBe('trials');
});

test.each([
  ['the trials of this proposal', { proposalAt: '2026-01-05', state: 'done', results: [] }, /Trials: /],
  ['a run of another proposal', { proposalAt: 'older', state: 'done', results: [] }, /Not tried yet/],
  ['a run still going', { proposalAt: '2026-01-05', state: 'running', results: [] }, /Not tried yet/],
])('the change says what %s said', async (_, run, words) => {
  sessionMap().set('s9', { sessionId: 's9', name: 'Night shift' });
  must(page.api.getAgentTrials).mockResolvedValue(trials({ proposal: { ...proposal, sourceSessionId: 's9' }, run: { ...run, cases: [] } }));
  render(tab());
  await act(async () => {});
  expect(document.querySelector('[data-instructions-proposal]')).toHaveTextContent('proposed by “Night shift”');
  expect(document.querySelector('[data-instructions-proposal] .ws-card-text')?.textContent).toMatch(words);
});

function Editor({ isDirty }: Readonly<{ isDirty: boolean }>) {
  useUnsaved(isDirty);
  return null;
}

test('an editor with unsaved work asks before it is closed, and a saved or closed one does not', () => {
  confirm.mockReturnValue(false);
  const view = render(<Editor isDirty />);
  expect(leaveEditors()).toBe(false);
  expect(confirm).toHaveBeenCalledWith('Discard what you wrote and did not save?');
  view.rerender(<Editor isDirty={false} />);
  expect(leaveEditors()).toBe(true);
  view.rerender(<Editor isDirty />);
  view.unmount();
  expect(leaveEditors()).toBe(true);
  expect(confirm).toHaveBeenCalledTimes(1);
});

test('leaving the agent asks about its draft: save, discard or stay', async () => {
  must(page.api.confirmUnsavedChanges).mockResolvedValueOnce('cancel').mockResolvedValueOnce('discard').mockResolvedValueOnce('save');
  must(page.api.updateAgentProfile).mockResolvedValue({});
  expect(await leaveDraft('a1', 'Reviewer')).toBe(true);
  setDraft('a1', 'x', 'old');
  expect(await leaveDraft('a1', 'Reviewer')).toBe(false);
  expect(saved('kept')).toBe('x');
  expect(await leaveDraft('a1', 'Reviewer')).toBe(true);
  expect(drafts.get().size).toBe(0);
  setDraft('a1', 'y', 'old');
  expect(await leaveDraft('a1', 'Reviewer')).toBe(true);
  expect(page.api.updateAgentProfile).toHaveBeenCalledWith('a1', { instructions: 'y' });
  expect(page.api.confirmUnsavedChanges).toHaveBeenCalledWith('the instructions of Reviewer');
});

test('picking another agent asks about the draft; another tab of the same agent does not', async () => {
  must(page.api.confirmUnsavedChanges).mockResolvedValue('cancel');
  selectedAgentId.set('a1');
  setDraft('a1', 'x', 'old');
  expect(await pickAgent('a1', 'settings')).toBe(true);
  expect(page.api.confirmUnsavedChanges).not.toHaveBeenCalled();
  expect(await pickAgent('a2')).toBe(false);
  expect(selectedAgentId.get()).toBe('a1');
  agentsData.set({ status: 'ready', rows: [], error: '' });
  expect(await pickAgent('a2')).toBe(false);
  expect(page.api.confirmUnsavedChanges).toHaveBeenLastCalledWith('the instructions of this agent');
});

test('an open editor keeps the user on the tab and the agent when they say no', async () => {
  confirm.mockReturnValue(false);
  render(<Editor isDirty />);
  selectedAgentId.set('a1');
  expect(await pickAgent('a1', 'settings')).toBe(false);
  expect(await pickAgent('a2')).toBe(false);
  expect(await pickAgent('a1', 'overview')).toBe(true);
  expect(await pickAgent('a1')).toBe(true);
  expect(agentTabId.get()).toBe('overview');
});

function pageFrame(): HTMLElement {
  document.body.innerHTML = '<button class="sidebar-tab" data-tab="agents"></button><div id="placeholder"></div><div id="terminal-area"></div><div id="agent-viewer" style="display:none"></div>';
  return must(document.querySelector<HTMLElement>('.sidebar-tab'));
}

test('the page of the agents takes the main area and is recorded for the back button', () => {
  pageFrame();
  const noted = vi.fn();
  setNoteScreen(noted);
  for (const show of [showAgentPage, showAgentsList]) show();
  expect(must(document.getElementById('agent-viewer')).style.display).toBe('flex');
  expect(must(document.getElementById('terminal-area')).style.display).toBe('none');
  expect(noted).toHaveBeenCalledTimes(2);
});

test('opening an agent’s page picks the Agents tab and the agent; not when the user keeps their draft', async () => {
  const sidebarTab = pageFrame();
  const clicked = vi.fn();
  sidebarTab.addEventListener('click', clicked);
  openAgentPage('a1', 'memory');
  await act(async () => {});
  expect([selectedAgentId.get(), agentTabId.get()]).toEqual(['a1', 'memory']);
  expect(clicked).toHaveBeenCalled();
  expect(must(document.getElementById('agent-viewer')).style.display).toBe('flex');
  must(document.getElementById('agent-viewer')).style.display = 'none';
  setDraft('a1', 'x', 'old');
  must(page.api.confirmUnsavedChanges).mockResolvedValue('cancel');
  openAgentPage('a2');
  await act(async () => {});
  expect(selectedAgentId.get()).toBe('a1');
  expect(must(document.getElementById('agent-viewer')).style.display).toBe('none');
  document.body.innerHTML = '';
});

test('a project window hands the page to the main window, a session window opens nothing', () => {
  setProjectWindowInfo({});
  openAgentPage('a1', 'memory');
  expect(page.api.runInMainWindow).toHaveBeenCalledWith('openAgentPage', ['a1', 'memory']);
  setProjectWindowInfo(null);
  setSessionWindowInfo({ sessionId: 's1' });
  openAgentPage('a1');
  expect(page.api.runInMainWindow).toHaveBeenCalledTimes(1);
  expect(selectedAgentId.get()).toBeNull();
});

test('another agent with nothing unsaved is picked at once, and with nothing kept there is nothing to give up', async () => {
  loadDrafts();
  expect(drafts.get().size).toBe(0);
  setDraft('a1', 'same', 'same');
  expect(localStorage.getItem(DRAFTS_KEY)).toBeNull();
  selectedAgentId.set('a1');
  expect(await pickAgent('a2', 'memory')).toBe(true);
  expect([selectedAgentId.get(), agentTabId.get()]).toEqual(['a2', 'memory']);
});
