// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice's panel: what is typed goes to the main process with the time it
// was begun, what came of it is shown and heard, a list is chosen from, and the
// voice's questions are answered. The main process is a fake one.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import type { ListeningMode, ListeningNow } from '../../../common/ipc/listening-api';
import type { SessionChangeRow, UndoAnswer } from '../../../common/ipc/session-changes-api';
import type { VoiceTurn } from '../../../common/ipc/voice-api';
import type { VoiceBoard, VoicePlan } from '../../../common/ipc/voice-plan-api';
import { must } from '../../../../testing/must';
import { said, settle } from '../../../../testing/main-says';

import { mountIsland, unmountIsland } from '../../app/mount';
import { dictationNews } from '../listening/dictation-news';
import { VoicePanel } from './VoicePanel';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const turn = (id: number, more: Partial<VoiceTurn> = {}): VoiceTurn => ({ id, said: `said ${id}`, action: `Action ${id}`, name: '', outcome: 'Done.', state: 'done', card: null, ...more });
const change = (id: number, more: Partial<SessionChangeRow> = {}): SessionChangeRow => ({ id, at: Date.UTC(2026, 0, 5, 10), what: `Change ${id}`, before: [], after: [], canUndo: true, undoneAt: null, ...more });

let turns: VoiceTurn[] = [];
let board: VoiceBoard | null = null;
let changes: SessionChangeRow[] = [];
let questions: Confirmation[] = [];
let undone: UndoAnswer = { ok: true };
const heard = { board: said<VoiceBoard | null>(), turns: said<VoiceTurn[]>(), changes: said<string[]>(), questions: said<Confirmation[]>(), listening: said<ListeningNow>() };
const api = {
  getVoiceBoard: () => Promise.resolve(board),
  onVoiceBoardChanged: heard.board.on,
  voicePlanInSight: vi.fn(() => Promise.resolve()),
  getVoiceTurns: vi.fn(() => Promise.resolve(turns)),
  onVoiceTurnsChanged: heard.turns.on,
  sayToVoice: vi.fn(() => Promise.resolve()),
  pickForVoice: vi.fn(() => Promise.resolve()),
  voiceListInSight: vi.fn(() => Promise.resolve()),
  stopVoiceThinking: vi.fn(() => Promise.resolve()),
  getSessionChanges: vi.fn(() => Promise.resolve(changes)),
  onSessionChangesChanged: heard.changes.on,
  undoSessionChange: vi.fn(() => Promise.resolve(undone)),
  getConfirmations: () => Promise.resolve(questions),
  onConfirmationsChanged: heard.questions.on,
  answerConfirmation: vi.fn(() => Promise.resolve({ ok: true })),
  confirmationInSight: vi.fn(() => Promise.resolve()),
  openExternal: vi.fn(() => Promise.resolve()),
  openFileWindow: vi.fn(() => Promise.resolve(true)),
  onListeningChanged: heard.listening.on,
  openVoiceCommand: vi.fn(() => Promise.resolve()),
  getListening: vi.fn((): Promise<ListeningNow | null> => Promise.resolve(null)),
  closeMicrophone: vi.fn(() => Promise.resolve()),
};

const all = <T extends HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)];
const texts = (selector: string) => all(selector).map((node) => node.textContent);
const button = (name: string): HTMLButtonElement => must(all<HTMLButtonElement>('button').find((each) => (each.getAttribute('aria-label') ?? each.textContent) === name));
const field = (): HTMLInputElement => must(document.querySelector<HTMLInputElement>('.voice-say input'));
const type = (text: string) =>
  settle(() => {
    must(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')).set?.call(field(), text);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
const submit = () =>
  settle(() => {
    must(document.querySelector('form')).requestSubmit();
  });
let place = document.createElement('main');
const open = () =>
  settle(() => {
    mountIsland(place, <VoicePanel />, { sync: true });
    field().focus();
  });
const listening = (mode: ListeningMode, isOn: boolean): ListeningNow => ({
  state: { mode, isHearing: false, isReady: true, isSpeaking: false, isWriting: false, isCalled: false, isForStop: false, isAlwaysOn: false, level: 0, problem: null },
  shortcut: { keys: 'Ctrl+Shift+Space', isOn, problem: null },
  hasEngine: true,
  toDownload: null,
  dictation: { hasButton: true, isLive: false },
});

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 5, 10), toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  [board, turns, changes, questions, undone] = [null, [], [], [], { ok: true }];
  place = document.createElement('main');
  document.body.replaceChildren(place);
  Object.assign(window, { api });
  // jsdom lays nothing out: nothing is ever in sight here.
  document.elementFromPoint = () => null;
});
afterEach(async () => {
  await settle(() => {
    unmountIsland(place, { sync: true });
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const each of Object.values(api)) if (vi.isMockFunction(each)) each.mockClear();
});

test('what is typed is said with the time it was begun, and the field is empty again', async () => {
  await open();
  await submit();
  await type('  ');
  expect(button('Send').disabled).toBe(true);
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
  api.getVoiceTurns.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  api.getVoiceTurns.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await open();
  await heard.turns.tell([turn(2)]);
  await settle(() => {
    answer([turn(1)]);
  });
  expect(texts('.voice-said')).toEqual(['said 2']);
});

test('with nothing said, or nothing understood, there are examples in the language of the computer, and one can be clicked', async () => {
  const language = vi.spyOn(navigator, 'language', 'get').mockReturnValue('it-IT');
  await open();
  expect(texts('.voice-example')).toEqual(['Apri una nuova sessione', 'Vai al piano', 'Apri le impostazioni']);
  language.mockReturnValue('en-US');
  await heard.turns.tell([turn(1, { state: 'unknown' })]);
  expect(texts('.voice-example')).toEqual(['Open a new session', 'Go to the plan', 'Open Settings']);
  await settle(() => {
    button('Go to the plan').click();
  });
  expect(api.sayToVoice).toHaveBeenCalledExactlyOnceWith('Go to the plan', Date.now());
});

test('a list to choose from is numbered, and a click picks its line', async () => {
  turns = [
    turn(7, {
      state: 'asks',
      card: {
        title: 'Which one?',
        isChoice: true,
        rows: [
          { text: 'Go to', name: 'Acme', detail: 'Project' },
          { text: 'Go to', name: 'Borsa' },
        ],
      },
    }),
  ];
  await open();
  expect(texts('.voice-lines--numbered li')).toEqual(['Go to AcmeProject', 'Go to Borsa']);
  expect(must(document.querySelector('ol.voice-lines')).getAttribute('aria-label')).toBe('Which one?');
  await settle(() => {
    button('Go to Borsa').click();
  });
  expect(api.pickForVoice).toHaveBeenCalledExactlyOnceWith(7, 2);
});

test('the main process hears while all of a list is in sight, and when it goes', async () => {
  const list = { title: 'Which one?', isChoice: true, rows: [{ text: 'Go to', name: 'Acme' }] };
  turns = [turn(7, { state: 'asks', card: list })];
  await open();
  await settle(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(api.voiceListInSight).not.toHaveBeenCalled();
  document.elementFromPoint = () => document.querySelector('.voice-lines--numbered button');
  await settle(() => {
    vi.advanceTimersByTime(500);
  });
  expect(api.voiceListInSight.mock.calls).toEqual([
    [7, true],
    [7, true],
  ]);
  await heard.turns.tell([turn(7)]);
  expect(api.voiceListInSight).toHaveBeenLastCalledWith(7, false);
});

/** A list that is open, and an answer that did not count, which leaves it there. */
const listed = () =>
  turn(7, {
    action: '',
    outcome: 'Press the keys and say its number, or click it.',
    state: 'asks',
    card: {
      title: 'Which one?',
      isChoice: true,
      rows: [
        { text: 'Go to', name: 'Acme' },
        { text: 'Go to', name: 'Borsa' },
      ],
    },
  });
const notCounted = (id: number) => turn(id, { action: 'Not done yet', outcome: `It does not count ${id}.`, state: 'asks' });

test('a list stays whole under an answer that does not count, and one of its lines can still be clicked', async () => {
  turns = [turn(6), listed()];
  await open();
  await heard.turns.tell([turn(6), listed(), notCounted(8)]);
  expect(texts('.voice-said')).toEqual(['said 8', 'said 7']);
  expect(texts('.voice-outcome, .voice-card-title')).toEqual(['It does not count 8.', 'Press the keys and say its number, or click it.', 'Which one?']);
  expect(texts('.voice-earlier li')).toEqual(['said 6Action 6']);
  await settle(() => {
    button('Go to Borsa').click();
  });
  expect(api.pickForVoice).toHaveBeenCalledExactlyOnceWith(7, 2);
  await heard.turns.tell([turn(6), turn(7, { action: '', outcome: 'Nothing was chosen.' }), notCounted(8)]);
  expect([texts('.voice-said'), all('.voice-lines').length, texts('.voice-earlier li')]).toEqual([['said 8'], 0, ['said 7Nothing was chosen.', 'said 6Action 6']]);
});

test('a list that was in front of the user is so without a break as answers that do not count come; not once something is over it', async () => {
  turns = [listed()];
  await open();
  document.elementFromPoint = () => document.querySelector('.voice-lines--numbered button');
  await settle(() => {
    vi.advanceTimersByTime(500);
  });
  const list = document.querySelector('.voice-lines--numbered');
  for (const next of [
    [listed(), notCounted(8)],
    [listed(), notCounted(8), notCounted(9)],
  ]) {
    await heard.turns.tell(next);
    await settle(() => {
      vi.advanceTimersByTime(500);
    });
  }
  expect(document.querySelector('.voice-lines--numbered')).toBe(list);
  expect(api.voiceListInSight.mock.calls).toEqual(Array.from({ length: 6 }, () => [7, true]));
  document.elementFromPoint = () => null;
  await settle(() => {
    vi.advanceTimersByTime(250);
  });
  expect(api.voiceListInSight).toHaveBeenLastCalledWith(7, false);
});

test('a question and a plan stay in front of the user as well, as something is said that does not count', async () => {
  const plan: VoicePlan = { id: 'p', revision: 1, hash: 'h', state: 'proposed', mode: null, answers: 'voice-or-click', expiresAt: Date.now() + 60_000, whyNoScreen: '', goal: 'The goal', steps: [], risks: [], touches: [], alternatives: [], questions: [], added: [], gone: [] };
  questions = [{ id: 'one', sessionId: 'user:voice', from: 'Voice', client: 'Voice', tool: 't', title: 'Question', details: [], askedAt: Date.now(), expiresAt: Date.now() + 60_000, answers: 'voice-or-click' }];
  board = { request: 'x', thinking: null, by: null, sent: [], problem: null, isInOtherLanguage: false, others: [], plan, explanation: null };
  turns = [turn(1)];
  await open();
  for (const [over, told] of [
    ['.confirm-title', api.confirmationInSight],
    ['.voice-plan-goal', api.voicePlanInSight],
  ] as const) {
    document.elementFromPoint = () => document.querySelector(over);
    await settle(() => {
      vi.advanceTimersByTime(500);
    });
    told.mockClear();
    await heard.turns.tell([turn(1), notCounted(2)]);
    await settle(() => {
      vi.advanceTimersByTime(500);
    });
    expect(
      told.mock.calls.map((args) => (args as unknown[]).at(-1)),
      over,
    ).toEqual([true, true]);
    await heard.turns.tell([turn(1)]);
  }
});

test("a name is set apart from the app's words; two that read the same have the time they were used last", async () => {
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
  expect(before.map((place) => place?.childElementCount)).toEqual([0, 0]);
  await heard.turns.tell([turn(1)]);
  await heard.questions.tell([{ id: 'one', sessionId: 'user:voice', from: 'Voice', client: 'Voice', tool: 't', title: 'Question', details: [], askedAt: Date.now(), expiresAt: Date.now() + 60_000 }]);
  expect(places().map((place, at) => [place === before[at], place?.childElementCount !== 0])).toEqual([
    [true, true],
    [true, true],
  ]);
});

test('after a click on what goes away, the keyboard is in the field, and Escape still closes', async () => {
  turns = [turn(7, { state: 'asks', card: { title: 'Which one?', isChoice: true, rows: [{ text: 'Go to', name: 'Acme' }] } })];
  await open();
  await settle(() => {
    button('Go to Acme').focus();
  });
  // Another change leaves it where it is.
  await heard.changes.tell(['user:voice']);
  expect(document.activeElement).toBe(button('Go to Acme'));
  await heard.turns.tell([turn(7)]);
  expect(document.activeElement).toBe(field());
  await heard.turns.tell([turn(8, { state: 'unknown' })]);
  const elsewhere = document.body.appendChild(document.createElement('input'));
  await settle(() => {
    must(document.querySelector<HTMLElement>('.voice-example')).focus();
  });
  await settle(() => {
    elsewhere.focus();
  });
  await heard.turns.tell([turn(9)]);
  expect(document.activeElement, 'whoever went elsewhere stays there').toBe(elsewhere);
  elsewhere.remove();
});

test('a button that goes grey gives the keyboard back too', async () => {
  changes = [change(1)];
  let answer: (undone: UndoAnswer) => void = () => {};
  api.undoSessionChange.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await open();
  await settle(() => {
    button('Undo').focus();
  });
  await settle(() => {
    button('Undo').click();
  });
  expect([button('Undo').disabled, document.activeElement === field()]).toEqual([true, true]);
  await settle(() => {
    answer({ ok: true });
  });
});

test('the lines of another card open a file or a page as the app does, or are only read', async () => {
  turns = [turn(1, { card: { title: 'Found', isChoice: false, rows: [{ text: 'index.ts', opens: { path: '/work/app/index.ts' } }, { text: 'The guide', opens: { url: 'https://example.com' } }, { text: 'Three tests' }] } })];
  await open();
  await settle(() => {
    button('index.ts').click();
  });
  await settle(() => {
    button('The guide').click();
  });
  expect(api.openFileWindow).toHaveBeenCalledExactlyOnceWith('/work/app/index.ts');
  expect(api.openExternal).toHaveBeenCalledExactlyOnceWith('https://example.com');
  expect([texts('div.voice-line'), document.querySelector('ol.voice-lines')]).toEqual([['Three tests'], null]);
  expect(texts('[role="alert"]')).toEqual([]);
  api.openFileWindow.mockResolvedValueOnce(false);
  await settle(() => {
    button('index.ts').click();
  });
  expect(texts('[role="alert"]')).toEqual(['It could not be opened: it is no longer there.']);
});

test('what the voice did, with Undo where there is a way back, and why it was refused', async () => {
  changes = [change(1), change(2, { canUndo: false }), change(3, { canUndo: false, undoneAt: 5 }), change(4), change(5), change(6)];
  await open();
  expect(api.getSessionChanges).toHaveBeenCalledWith('user:voice');
  expect(texts('.voice-change .voice-line-text')).toEqual(['Change 1', 'Change 2', 'Change 3', 'Change 4', 'Change 5']);
  expect([texts('.voice-change .voice-line-detail')[2], all('.voice-change .ws-btn').length]).toEqual(['Undone', 3]);
  undone = { ok: false, error: 'It changed since.' };
  await settle(() => {
    button('Undo').click();
  });
  expect(api.undoSessionChange).toHaveBeenCalledExactlyOnceWith('user:voice', 1);
  expect(texts('[role="alert"]')).toEqual(['It changed since.']);
  undone = { ok: true };
  await settle(() => {
    button('Undo').click();
  });
  expect(texts('[role="alert"]')).toEqual([]);
  changes = [];
  await heard.changes.tell(['user:voice']);
  expect(document.querySelector('.voice-changes')).toBeNull();
});

test("the voice's questions are in it, with the time they have, and nobody else's", async () => {
  const question = (id: string, sessionId: string): Confirmation => ({
    id,
    sessionId,
    from: 'Voice',
    client: 'Voice',
    tool: 't',
    title: `Question ${id}`,
    details: [{ label: 'Folder', value: '/work' }],
    askedAt: Date.now(),
    expiresAt: Date.now() + 60_000,
    answers: 'voice-or-click',
  });
  questions = [question('one', 'user:voice'), question('two', 's1')];
  await open();
  expect(texts('.confirm-title')).toEqual(['Question one']);
  expect(must(document.querySelector('.voice-questions [role="timer"]')).textContent).toBe('No answer in 60 s counts as a no.');
  const allow = (): HTMLButtonElement => must(document.querySelector('.voice-questions .ws-btn--primary'));
  expect(allow().disabled).toBe(true);
  await settle(() => {
    vi.advanceTimersByTime(1000);
  });
  await settle(() => {
    allow().click();
  });
  expect(api.answerConfirmation).toHaveBeenCalledExactlyOnceWith('one', true);
  await heard.questions.tell([question('two', 's1')]);
  expect(document.querySelector('.voice-questions')?.childElementCount).toBe(0);
});

test('its microphone opens for a command and closes, and is not there where there is none', async () => {
  await open();
  const speak = () => button('Speak');
  expect(all('.voice-microphone')).toEqual([]);
  await heard.listening.tell(listening('off', false));
  expect([speak().title, speak().getAttribute('aria-pressed')]).toEqual(['Speak', 'false']);
  await heard.listening.tell(listening('off', true));
  expect(speak().title).toMatch(/^Speak \(.+, from any app\)$/);
  await settle(() => {
    speak().click();
  });
  expect(api.openVoiceCommand).toHaveBeenCalledOnce();
  await heard.listening.tell(listening('command', true));
  expect([speak().title, speak().getAttribute('aria-pressed')]).toEqual(['Close the microphone', 'true']);
  await settle(() => {
    speak().click();
  });
  expect([api.closeMicrophone.mock.calls.length, api.openVoiceCommand.mock.calls.length]).toEqual([1, 1]);
  await heard.listening.tell({ ...listening('off', false), hasEngine: false });
  await settle(() => {
    speak().click();
  });
  expect(api.openVoiceCommand).toHaveBeenCalledOnce();
  expect(dictationNews.get()?.why).toBe('Download an engine first, in Settings › Voice.');
  dictationNews.set(null);
});

test('what the model is at is shown as it goes on, and can be stopped', async () => {
  turns = [turn(1, { state: 'working', outcome: '', action: '' })];
  await open();
  expect(texts('.voice-outcome')).toEqual(['Working on it…']);
  expect(all('.voice-turn button')).toEqual([]);
  await heard.turns.tell([turn(1, { state: 'working', outcome: 'Thinking…', action: '', isThinking: true })]);
  expect(texts('.voice-outcome')).toEqual(['Thinking…']);
  await settle(() => {
    button('Stop').click();
  });
  expect(api.stopVoiceThinking).toHaveBeenCalledOnce();
  await heard.turns.tell([turn(1, { outcome: 'Stopped.', isThinking: false })]);
  expect(all('.voice-turn button')).toEqual([]);
});

test('a task that is thought through takes the room of what was said before and of what was done; the field and the last thing said stay', async () => {
  [turns, changes] = [[turn(1), turn(2)], [change(1)]];
  await open();
  expect(all('.voice-changes, .voice-earlier').length).toBeGreaterThan(0);
  const by = { provider: 'local', label: 'Local model', model: '', effort: '' };
  await heard.board.tell({ request: 'x', thinking: { by, at: 'plan', since: Date.now(), asks: false }, by: null, sent: [], problem: null, isInOtherLanguage: false, others: [], plan: null, explanation: null });
  expect([texts('[role="status"]').some((text) => text.includes('Local model is thinking')), all('.voice-changes, .voice-earlier').length, texts('.voice-outcome').length]).toEqual([true, 0, 1]);
  expect(field()).toBeTruthy();
  await heard.board.tell(null);
  expect(all('.voice-changes')).toHaveLength(1);
});

test('what is shown elsewhere needs no words under its name', async () => {
  turns = [turn(1, { action: 'Think it through', outcome: '' })];
  await open();
  expect([texts('.voice-action'), texts('.voice-outcome')]).toEqual([['Think it through'], ['']]);
});
