// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice's panel: what is typed goes to the main process with the time it
// was begun, what came of it is shown and heard, a list is chosen from, and the
// keyboard goes in and out. The main process is a fake one.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import type { SessionChangeRow, UndoAnswer } from '../../../common/ipc/session-changes-api';
import type { VoiceTurn } from '../../../common/ipc/voice-api';
import { must } from '../../../../testing/must';

const files = vi.hoisted(() => ({ openFileInWindow: vi.fn(() => Promise.resolve()) }));
const sidebar = vi.hoisted(() => ({ revealFromSidebar: vi.fn<(takeFocus: boolean) => void>() }));
vi.mock('../files/files-view', () => files);
vi.mock('../sidebar/reveal', () => sidebar);
vi.mock('../../app/shell/open-in-app', () => ({ openInApp: vi.fn() }));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => false, sessionWindow: () => false }));
vi.mock('../../app/shell/state', async () => {
  const { ObservableValue } = await import('../../state/observable');
  const front = new ObservableValue(null);
  return { openSessions: new Map<string, object>(), appValue: () => front };
});

import { installConfirmations } from '../confirmations/install';
import { isVoicePanelOpen } from './open-state';
import { installVoice, toggleVoicePanel } from './VoiceDock';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const turn = (id: number, more: Partial<VoiceTurn> = {}): VoiceTurn => ({ id, said: `said ${id}`, action: `Action ${id}`, name: '', outcome: 'Done.', state: 'done', card: null, ...more });
const change = (id: number, more: Partial<SessionChangeRow> = {}): SessionChangeRow => ({ id, at: Date.UTC(2026, 0, 5, 10), what: `Change ${id}`, before: [], after: [], canUndo: true, undoneAt: null, ...more });

let turns: VoiceTurn[] = [];
let changes: SessionChangeRow[] = [];
let questions: Confirmation[] = [];
let undone: UndoAnswer = { ok: true };
const settle = (does: () => unknown = () => {}) => act(async () => {
  does();
  for (let wait = 0; wait < 10; wait++) await Promise.resolve();
});
/** Something the main process says: who listens to it, and a way to say it. */
function said<T>() {
  const callbacks = new Set<(value: T) => void>();
  return {
    on: (callback: (value: T) => void) => { callbacks.add(callback); return () => { callbacks.delete(callback); }; },
    tell: (value: T) => settle(() => { for (const callback of callbacks) callback(value); }),
  };
}
const heard = { turns: said<VoiceTurn[]>(), changes: said<string[]>(), questions: said<Confirmation[]>() };
const api = {
  getVoiceTurns: vi.fn(() => Promise.resolve(turns)), onVoiceTurnsChanged: heard.turns.on,
  sayToVoice: vi.fn(() => Promise.resolve()), pickForVoice: vi.fn(() => Promise.resolve()), voiceListInSight: vi.fn(() => Promise.resolve()),
  getSessionChanges: vi.fn(() => Promise.resolve(changes)), onSessionChangesChanged: heard.changes.on, undoSessionChange: vi.fn(() => Promise.resolve(undone)),
  getConfirmations: () => Promise.resolve(questions), onConfirmationsChanged: heard.questions.on, answerConfirmation: vi.fn(() => Promise.resolve({ ok: true })),
  openExternal: vi.fn(() => Promise.resolve()),
};

const all = <T extends HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)];
const texts = (selector: string) => all(selector).map(node => node.textContent);
const button = (name: string): HTMLButtonElement => must(all<HTMLButtonElement>('button').find(each => (each.getAttribute('aria-label') ?? each.textContent) === name));
const field = (): HTMLInputElement => must(document.querySelector<HTMLInputElement>('.voice-say input'));
const type = (text: string) => settle(() => {
  must(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')).set?.call(field(), text);
  field().dispatchEvent(new Event('input', { bubbles: true }));
});
const submit = () => settle(() => { must(document.querySelector('form')).requestSubmit(); });
const open = async (): Promise<void> => {
  await settle(installVoice);
  await settle(toggleVoicePanel);
};

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 5, 10), toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  [turns, changes, questions, undone] = [[], [], [], { ok: true }];
  isVoicePanelOpen.set(false);
  document.body.innerHTML = '<button id="before">Before</button>';
  must(document.getElementById('before')).focus();
  Object.assign(window, { api });
  // jsdom lays nothing out: nothing is ever in sight here.
  document.elementFromPoint = () => null;
});
afterEach(async () => {
  await settle(() => { isVoicePanelOpen.set(false); });
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const each of Object.values(api)) if (vi.isMockFunction(each)) each.mockClear();
  files.openFileInWindow.mockClear();
  sidebar.revealFromSidebar.mockClear();
});

test('its command opens it on its field, comes back to it, and closes it from inside', async () => {
  await settle(installVoice);
  expect(document.querySelector('.voice-dock')).toBeNull();
  await settle(toggleVoicePanel);
  expect(document.activeElement).toBe(field());
  await settle(() => { must(document.getElementById('before')).focus(); });
  await settle(toggleVoicePanel);
  expect(document.activeElement).toBe(field());
  await settle(toggleVoicePanel);
  expect(document.querySelector('.voice-dock')).toBeNull();
  expect(document.activeElement?.id).toBe('before');
});

test('its keys pressed in the sidebar\'s own window bring this one forward, and do not close it', async () => {
  await open();
  expect(sidebar.revealFromSidebar).toHaveBeenCalledExactlyOnceWith(true);
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  await settle(toggleVoicePanel);
  expect([sidebar.revealFromSidebar.mock.calls.length, document.activeElement === field()]).toEqual([2, true]);
});

test('Escape and the cross close it, and the page behind does not hear that Escape; another key does nothing', async () => {
  const page = vi.fn<(event: Event) => void>();
  document.addEventListener('keydown', page);
  await open();
  const press = (key: string) => settle(() => { field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
  await press('a');
  expect([page.mock.calls.length, isVoicePanelOpen.get()]).toEqual([1, true]);
  await press('Escape');
  expect([page.mock.calls.length, isVoicePanelOpen.get(), document.activeElement?.id]).toEqual([1, false, 'before']);
  await settle(toggleVoicePanel);
  // Whoever went on somewhere else stays there.
  const elsewhere = document.body.appendChild(document.createElement('input'));
  await settle(() => { elsewhere.focus(); });
  await settle(() => { button('Close').click(); });
  expect(document.activeElement).toBe(elsewhere);
  document.removeEventListener('keydown', page);
});

test('what is typed is said with the time it was begun, and the field is empty again', async () => {
  await open();
  await submit();
  await type('  ');
  expect(button('Do it').disabled).toBe(true);
  await submit();
  expect(api.sayToVoice).not.toHaveBeenCalled();
  await type('');
  vi.setSystemTime(Date.UTC(2026, 0, 5, 11));
  await type('s');
  vi.setSystemTime(Date.UTC(2026, 0, 5, 12));
  await type('sì');
  await submit();
  expect(api.sayToVoice).toHaveBeenCalledExactlyOnceWith('sì', Date.UTC(2026, 0, 5, 11));
  expect(field().value).toBe('');
});

test('what came of it is read out; the ones before are a line each', async () => {
  turns = [turn(1), turn(2, { action: '', outcome: 'That is no command I know.', state: 'unknown' }), turn(3)];
  await open();
  expect(texts('.voice-said, .voice-action, .voice-outcome')).toEqual(['said 3', 'Action 3', 'Done.']);
  expect(must(document.querySelector('.voice-outcome')).closest('[role="status"]')).not.toBeNull();
  expect(texts('.voice-earlier li')).toEqual(['said 2That is no command I know.', 'said 1Action 1']);
  expect(document.querySelector('.voice-examples')).toBeNull();
  await heard.turns.tell([turn(4, { action: '', outcome: '', state: 'working' })]);
  expect(texts('.voice-said, .voice-action, .voice-outcome')).toEqual(['said 4', 'Working on it…']);
  expect(document.querySelector('.voice-earlier')).toBeNull();
});

test('a change heard while the first answer is on its way is newer than it', async () => {
  let answer: (first: VoiceTurn[]) => void = () => {};
  api.getVoiceTurns.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  api.getVoiceTurns.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  await open();
  await heard.turns.tell([turn(2)]);
  await settle(() => { answer([turn(1)]); });
  expect(texts('.voice-said')).toEqual(['said 2']);
});

test('with nothing said, or nothing understood, there are examples in the language of the computer, and one can be clicked', async () => {
  const language = vi.spyOn(navigator, 'language', 'get').mockReturnValue('it-IT');
  await open();
  expect(texts('.voice-example')).toEqual(['Apri una nuova sessione', 'Vai al piano', 'Apri le impostazioni']);
  language.mockReturnValue('en-US');
  await heard.turns.tell([turn(1, { state: 'unknown' })]);
  expect(texts('.voice-example')).toEqual(['Open a new session', 'Go to the plan', 'Open Settings']);
  await settle(() => { button('Go to the plan').click(); });
  expect(api.sayToVoice).toHaveBeenCalledExactlyOnceWith('Go to the plan', Date.now());
});

test('a list to choose from is numbered, and a click picks its line', async () => {
  turns = [turn(7, { state: 'asks', card: { title: 'Which one?', isChoice: true, rows: [{ text: 'Go to', name: 'Acme', detail: 'Project' }, { text: 'Go to', name: 'Borsa' }] } })];
  await open();
  expect(texts('.voice-lines--numbered li')).toEqual(['Go to AcmeProject', 'Go to Borsa']);
  expect(must(document.querySelector('ol.voice-lines')).getAttribute('aria-label')).toBe('Which one?');
  await settle(() => { button('Go to Borsa').click(); });
  expect(api.pickForVoice).toHaveBeenCalledExactlyOnceWith(7, 2);
});

test('the main process hears while all of a list is in sight, and when it goes', async () => {
  const list = { title: 'Which one?', isChoice: true, rows: [{ text: 'Go to', name: 'Acme' }] };
  turns = [turn(7, { state: 'asks', card: list })];
  await open();
  await settle(() => { vi.advanceTimersByTime(1000); });
  expect(api.voiceListInSight).not.toHaveBeenCalled();
  document.elementFromPoint = () => document.querySelector('.voice-lines--numbered button');
  await settle(() => { vi.advanceTimersByTime(500); });
  expect(api.voiceListInSight.mock.calls).toEqual([[7, true], [7, true]]);
  await heard.turns.tell([turn(7)]);
  expect(api.voiceListInSight).toHaveBeenLastCalledWith(7, false);
});

test('a name is set apart from the app\'s words; two that read the same have the time they were used last', async () => {
  const at = Date.UTC(2026, 0, 5, 9);
  const twin = { text: 'Go to', name: 'Open Settings', detail: 'Session of Acme' };
  turns = [turn(1, { action: 'Go to', name: 'Allow' }), turn(2, { action: 'Go to', name: 'Allow', card: { title: 'Which one?', isChoice: true, rows: [{ ...twin, at }, { ...twin, detail: '', at }, twin] } })];
  await open();
  expect(texts('.voice-name')).toEqual(['Allow', 'Open Settings', 'Open Settings', 'Open Settings', 'Allow']);
  expect(all('.voice-name').every(({ tagName }) => tagName === 'BDI')).toBe(true);
  const time = new Date(at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
  expect(texts('.voice-lines .voice-line-detail')).toEqual([`Session of Acme, ${time}`, time, 'Session of Acme']);
});

test('the places a reader listens to are there before anything comes into them', async () => {
  await open();
  const places = () => [document.querySelector('.voice-turn [role="status"]'), document.querySelector('.voice-questions[aria-live]')];
  const before = places();
  expect(before.map(place => place?.childElementCount)).toEqual([0, 0]);
  await heard.turns.tell([turn(1)]);
  await heard.questions.tell([{ id: 'one', sessionId: 'user:voice', from: 'Voice', client: 'Voice', tool: 't', title: 'Question', details: [], askedAt: Date.now(), expiresAt: Date.now() + 60_000 }]);
  expect(places().map((place, at) => [place === before[at], place?.childElementCount !== 0])).toEqual([[true, true], [true, true]]);
});

test('after a click on what goes away, the keyboard is in the field, and Escape still closes', async () => {
  turns = [turn(7, { state: 'asks', card: { title: 'Which one?', isChoice: true, rows: [{ text: 'Go to', name: 'Acme' }] } })];
  await open();
  await settle(() => { button('Go to Acme').focus(); });
  // Another change leaves it where it is.
  await heard.changes.tell(['user:voice']);
  expect(document.activeElement).toBe(button('Go to Acme'));
  await heard.turns.tell([turn(7)]);
  expect(document.activeElement).toBe(field());
  await heard.turns.tell([turn(8, { state: 'unknown' })]);
  const elsewhere = document.body.appendChild(document.createElement('input'));
  await settle(() => { must(document.querySelector<HTMLElement>('.voice-example')).focus(); });
  await settle(() => { elsewhere.focus(); });
  await heard.turns.tell([turn(9)]);
  expect(document.activeElement, 'whoever went elsewhere stays there').toBe(elsewhere);
  elsewhere.remove();
});

test('a button that goes grey gives the keyboard back too', async () => {
  changes = [change(1)];
  let answer: (undone: UndoAnswer) => void = () => {};
  api.undoSessionChange.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  await open();
  await settle(() => { button('Undo').focus(); });
  await settle(() => { button('Undo').click(); });
  expect([button('Undo').disabled, document.activeElement === field()]).toEqual([true, true]);
  await settle(() => { answer({ ok: true }); });
});

test('the lines of another card open a file or a page as the app does, or are only read', async () => {
  turns = [turn(1, { card: { title: 'Found', isChoice: false, rows: [{ text: 'index.ts', opens: { path: '/work/app/index.ts' } }, { text: 'The guide', opens: { url: 'https://example.com' } }, { text: 'Three tests' }] } })];
  await open();
  await settle(() => { button('index.ts').click(); });
  await settle(() => { button('The guide').click(); });
  expect(files.openFileInWindow).toHaveBeenCalledExactlyOnceWith('/work/app/index.ts');
  expect(api.openExternal).toHaveBeenCalledExactlyOnceWith('https://example.com');
  expect([texts('div.voice-line'), document.querySelector('ol.voice-lines')]).toEqual([['Three tests'], null]);
});

test('what the voice did, with Undo where there is a way back, and why it was refused', async () => {
  changes = [change(1), change(2, { canUndo: false }), change(3, { canUndo: false, undoneAt: 5 }), change(4), change(5), change(6)];
  await open();
  expect(api.getSessionChanges).toHaveBeenCalledWith('user:voice');
  expect(texts('.voice-change .voice-line-text')).toEqual(['Change 1', 'Change 2', 'Change 3', 'Change 4', 'Change 5']);
  expect([texts('.voice-change .voice-line-detail')[2], all('.voice-change .ws-btn').length]).toEqual(['Undone', 3]);
  undone = { ok: false, error: 'It changed since.' };
  await settle(() => { button('Undo').click(); });
  expect(api.undoSessionChange).toHaveBeenCalledExactlyOnceWith('user:voice', 1);
  expect(texts('[role="alert"]')).toEqual(['It changed since.']);
  undone = { ok: true };
  await settle(() => { button('Undo').click(); });
  expect(texts('[role="alert"]')).toEqual([]);
  changes = [];
  await heard.changes.tell(['user:voice']);
  expect(document.querySelector('.voice-changes')).toBeNull();
});

test('while it is open the voice\'s questions are in it, with the time they have, and the others stay in the corner', async () => {
  const question = (id: string, sessionId: string): Confirmation => ({
    id, sessionId, from: 'Voice', client: 'Voice', tool: 't', title: `Question ${id}`, details: [{ label: 'Folder', value: '/work' }], askedAt: Date.now(), expiresAt: Date.now() + 60_000, answers: 'voice-or-click',
  });
  questions = [question('one', 'user:voice'), question('two', 's1')];
  await settle(installConfirmations);
  expect(texts('.confirm-stack .confirm-title')).toEqual(['Question one', 'Question two']);
  await open();
  expect([texts('.confirm-stack .confirm-title'), texts('.voice-questions .confirm-title')]).toEqual([['Question two'], ['Question one']]);
  expect(must(document.querySelector('.voice-questions [role="timer"]')).textContent).toBe('No answer in 60 s counts as a no.');
  const allow = (): HTMLButtonElement => must(document.querySelector('.voice-questions .ws-btn--primary'));
  expect(allow().disabled).toBe(true);
  await settle(() => { vi.advanceTimersByTime(1000); });
  await settle(() => { allow().click(); });
  expect(api.answerConfirmation).toHaveBeenCalledExactlyOnceWith('one', true);
  await heard.questions.tell([question('two', 's1')]);
  expect(document.querySelector('.voice-questions')?.childElementCount).toBe(0);
  await settle(toggleVoicePanel);
  expect(texts('.confirm-stack .confirm-title')).toEqual(['Question two']);
});
