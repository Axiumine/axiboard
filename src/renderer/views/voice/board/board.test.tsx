// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board: who thinks and who thought, what left the computer, the steps with
// their marks and their sessions, the yes that waits until all was read, and an
// explanation where nothing acts. The main process is a fake one.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { VoiceBoard, VoicePlan, VoicePlanAct, VoicePlanStep } from '../../../../common/ipc/voice-plan-api';
import { must } from '../../../../../testing/must';
import { mountIsland, unmountIsland } from '../../../app/mount';
import { Board } from './Board';
import { useBoard } from './useBoard';

vi.mock('../../../genui/GenUiView', () => ({
  GenUiView: ({ source }: { source: string }) => (
    <a className="drawn" href="https://example.com">
      {source}
    </a>
  ),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const LOCAL = { provider: 'local', label: 'Local model', model: 'small', effort: '' };
const CODEX = { provider: 'codex', label: 'Codex', model: 'm', effort: 'high' };
const EXACT = { id: 'p', revision: 1, hash: 'h1' };
const step = (id: number, more: Partial<VoicePlanStep> = {}): VoicePlanStep => ({ id: `step-${id}`, text: `Step ${id}`, marks: [], apps: [], never: [], state: 'waiting', isYours: false, isNew: false, note: '', where: null, sessions: [], ...more });
const plan = (more: Partial<VoicePlan> = {}): VoicePlan => ({
  id: 'p',
  revision: 1,
  hash: 'h1',
  state: 'proposed',
  mode: null,
  answers: 'voice-or-click',
  expiresAt: Date.now() + 30 * 60_000,
  whyNoScreen: 'It is turned off.',
  goal: 'The goal',
  steps: [step(1), step(2)],
  risks: [],
  touches: [],
  alternatives: [],
  questions: [],
  added: [],
  gone: [],
  ...more,
});
const board = (more: Partial<VoiceBoard> = {}): VoiceBoard => ({ request: 'The task', thinking: null, by: LOCAL, sent: [], problem: null, isInOtherLanguage: false, others: [{ provider: 'claude', label: 'Claude Code' }], plan: plan(), explanation: null, ...more });

let shown: VoiceBoard | null = null;
let answer = '';
/** The steps brought in sight. */
let brought: string[] = [];
const listeners = new Set<(next: VoiceBoard | null) => void>();
const api = {
  getVoiceBoard: vi.fn(() => Promise.resolve(shown)),
  onVoiceBoardChanged: (callback: (next: VoiceBoard | null) => void) => {
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
    };
  },
  voicePlanInSight: vi.fn(() => Promise.resolve()),
  approveVoicePlan: vi.fn(() => Promise.resolve(answer)),
  actOnVoicePlan: vi.fn<(act: VoicePlanAct) => Promise<string>>(() => Promise.resolve(answer)),
};
const settle = (does: () => unknown = () => {}) =>
  act(async () => {
    does();
    for (let wait = 0; wait < 10; wait++) await Promise.resolve();
  });
const pass = (ms: number) =>
  settle(() => {
    vi.advanceTimersByTime(ms);
  });
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const texts = (selector: string) => all(selector).map((node) => node.textContent);
const words = () => document.body.textContent;
const button = (name: string): HTMLButtonElement => must([...document.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent) === name));
const press = (name: string) =>
  settle(() => {
    button(name).click();
  });
/** The second press of a double click. */
const pressAgain = (name: string) =>
  settle(() => {
    button(name).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
  });
const acts = () => api.actOnVoicePlan.mock.calls.map(([did]) => did);

function Shown() {
  const now = useBoard();
  return now ? <Board board={now} /> : <p>Nothing</p>;
}
let place = document.createElement('main');
const show = (next: VoiceBoard | null) => {
  shown = next;
  return settle(() => {
    mountIsland(place, <Shown />, { sync: true });
  });
};
const tell = (next: VoiceBoard | null) =>
  settle(() => {
    for (const listener of listeners) listener(next);
  });
/** How tall the text of the plan is, in a box of 100. */
const tall = (height: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(height);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
};

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 5, 10) });
  answer = '';
  place = document.createElement('main');
  document.body.replaceChildren(place);
  document.elementFromPoint = () => document.querySelector('.voice-plan-goal');
  brought = [];
  HTMLElement.prototype.scrollIntoView = function scrolled(this: HTMLElement) {
    brought.push(this.querySelector('.voice-step-text')?.textContent ?? '');
  };
  Object.assign(window, { api });
});
afterEach(async () => {
  await settle(() => {
    unmountIsland(place);
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  listeners.clear();
});

test('it follows the main process, whose first answer is old once a change was heard', async () => {
  let give: (first: VoiceBoard | null) => void = () => {};
  api.getVoiceBoard.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        give = resolve;
      }),
  );
  await show(null);
  await tell(board({ plan: plan({ goal: 'The new one' }) }));
  await settle(() => {
    give(board({ plan: plan({ goal: 'The old one' }) }));
  });
  expect(texts('.voice-plan-goal')).toEqual(['The new one']);
  await tell(null);
  expect(words()).toBe('Nothing');
});

test('who thinks, for how long, and the way to end it', async () => {
  await show(board({ plan: null, by: null, thinking: { by: CODEX, at: 'plan', since: Date.now(), asks: false } }));
  expect(texts('[role="status"]')).toEqual(['Codex is thinking the task through…']);
  await pass(3000);
  expect(texts('[role="timer"]')).toEqual(['3 s']);
  await press('Cancel');
  expect(acts()).toEqual([{ act: 'cancel-thinking' }]);
  await tell(board({ plan: null, by: null, thinking: { by: CODEX, at: 'plan', since: Date.now(), asks: true } }));
  expect([texts('[role="status"]'), texts('[role="timer"]')]).toEqual([['Nothing has left this computer: Codex waits for your yes.'], []]);
});

test('what went wrong, with another try and who else could do it', async () => {
  await show(board({ plan: null, by: null, problem: 'Ollama does not answer.' }));
  expect(texts('.voice-problem p')).toEqual(['Ollama does not answer.']);
  await press('Try again');
  await press('Ask Claude Code');
  expect(acts()).toEqual([{ act: 'think-again' }, { act: 'think-with', provider: 'claude' }]);
  await tell(board({ problem: 'No.' }));
  expect(texts('.voice-problem button')).toEqual(['Try again']);
});

test('the local model: what it is good for, that nothing left, and the same task by a CLI, which says that it leaves', async () => {
  await show(board({ isInOtherLanguage: true }));
  expect(texts('.voice-thought > p')).toEqual(['Thought through by the local model. Good for simple tasks: read each step. small', 'Nothing left this computer.', 'It came in another language than yours, twice.']);
  expect(words()).toContain('Claude Code(it leaves this computer)');
  await press('Claude Code');
  expect(acts()).toEqual([{ act: 'think-with', provider: 'claude' }]);
  await tell(board({ by: null, others: [] }));
  expect(texts('.voice-thought > p')[0]).toBe('Made while you talked, by the local model. Good for simple tasks: read each step.');
});

test('a CLI: its model and effort, and each text that left, to the letter', async () => {
  await show(board({ by: CODEX, sent: ['The task'] }));
  expect(texts('.voice-thought > p')).toEqual(['Thought through by Codex (m, high).']);
  expect([texts('summary'), texts('pre')]).toEqual([['One text left this computer: read it'], ['The task']]);
  await tell(board({ by: { ...CODEX, model: '', effort: '' }, sent: ['a', 'b'] }));
  expect([texts('.voice-thought > p'), texts('summary'), texts('pre')]).toEqual([['Thought through by Codex.'], ['2 texts left this computer: read them'], ['a', 'b']]);
});

test('a step says what it marks, the apps it uses and all its sessions start with; those together say so', async () => {
  const details = (prompt: string) => [
    { label: 'Project', value: 'App' },
    { label: 'CLI', value: 'Codex' },
    { label: 'Prompt', value: prompt },
  ];
  await show(
    board({
      plan: plan({
        steps: [
          step(1, { marks: ['deletes', 'unsure', 'other'], apps: ['Figma', 'Terminal'], never: [{ app: 'Terminal', why: 'It can run commands.' }], isNew: true }),
          step(2, {
            sessions: [
              { details: details('one'), sessionId: null, state: null },
              { details: details('two'), sessionId: null, state: null },
            ],
          }),
          step(3, { sessions: [{ details: details('three'), sessionId: null, state: null }] }),
        ],
        risks: ['Slow'],
        questions: ['When?'],
        added: ['Slow', 'The goal'],
        gone: ['The old step'],
      }),
    }),
  );
  expect(texts('.voice-tag')).toEqual(['New', 'New', 'Deletes', 'May change things', 'other', 'Uses the screen of Figma', 'Uses the screen of Terminal', 'New']);
  expect(texts('.voice-step-note')).toEqual(['Axiboard never uses Terminal: this step is yours. It can run commands.']);
  expect(texts('.voice-step .voice-heading')).toEqual(['It starts 2 sessions, together', 'It starts a session']);
  expect(texts('.voice-session dd')).toEqual(['App', 'Codex', 'one', 'App', 'Codex', 'two', 'App', 'Codex', 'three']);
  expect(texts('.voice-plan-list h4')).toEqual(['No longer in the plan', 'What may go wrong', 'What only you can say']);
  expect(texts('del')).toEqual(['The old step']);
  await press('Explain step 2');
  await press('Take out step 2');
  expect(acts()).toEqual([
    { act: 'explain', step: 2 },
    { act: 'remove-step', plan: EXACT, stepId: 'step-2' },
  ]);
  // The second press of a double click is for nothing: another step may be under it by then.
  await pressAgain('Take out step 2');
  expect(acts()).toHaveLength(2);
});

test('at work: what each session does, with a way to open it, and what is left to the user', async () => {
  const session = (sessionId: string, state: string) => ({ details: [], sessionId, state });
  await show(
    board({
      plan: plan({ state: 'approved', mode: 'do-it', steps: [step(1, { state: 'done' }), step(2, { state: 'running', sessions: [session('a', 'working'), session('b', 'waiting'), session('c', 'odd')] }), step(3, { state: 'failed', note: 'It did not start.' }), step(4, { isYours: true, note: 'This one is yours.' })] }),
    }),
  );
  expect(texts('.voice-state')).toEqual(['Done', 'At work', 'At work', 'Waits for you', 'odd', 'Not done']);
  expect(texts('.voice-step-note')).toEqual(['It did not start.', 'This one is yours.']);
  expect(all('[aria-current="step"]')).toHaveLength(2);
  expect(new Set(brought)).toEqual(new Set(['Step 2']));
  await settle(() => {
    must(all('.voice-session-now button')[1]).click();
  });
  await press('Try again');
  await settle(() => {
    must(all('.voice-step--yours button')[0]).click();
  });
  await press('Pause');
  await pressAgain('Pause');
  await press('Stop');
  expect(acts()).toEqual([{ act: 'open-session', sessionId: 'b' }, { act: 'try-again' }, { act: 'step-done', plan: EXACT, stepId: 'step-4' }, { act: 'pause' }, { act: 'stop' }]);
  expect(all('.voice-step--done button, .voice-thought button, .voice-change-plan')).toHaveLength(0);
});

test('"Show me where" is a click on an app of the step to do now, with who gets the picture before it', async () => {
  const where = { apps: ['Notes'], goesTo: null, whyNot: '', looking: null, waits: '', note: '' };
  const guided = (more: Partial<NonNullable<VoicePlanStep['where']>>) => board({ plan: plan({ state: 'approved', mode: 'guide', steps: [step(1, { isYours: true, where: { ...where, ...more } }), step(2)] }) });
  await show(guided({}));
  expect(texts('.voice-step-note')).toEqual(['One picture of its window is looked at by the local model, and stays on this computer. It only marks the place, and presses nothing. It can be wrong: read what is there before you press it.', '']);
  await press('Show me where');
  await pressAgain('Show me where');
  expect(acts()).toEqual([{ act: 'show-where', plan: EXACT, stepId: 'step-1', app: 'Notes', goesTo: null }]);
  await tell(guided({ looking: 'Notes' }));
  expect([button('Show me where').disabled, texts('[role="status"]').at(-1)]).toEqual([true, 'Looking at the window of Notes…']);
  await tell(guided({ apps: ['Notes', 'Figma'], goesTo: 'Claude Code', note: 'It is marked.' }));
  expect(texts('.voice-step-note')).toEqual(['One picture of its window, with all it shows, goes to the model of Claude Code. It only marks the place, and presses nothing.', 'It is marked.']);
  await press('Show me where in Figma');
  expect(acts().at(-1)).toEqual({ act: 'show-where', plan: EXACT, stepId: 'step-1', app: 'Figma', goesTo: 'Claude Code' });
  await tell(guided({ whyNot: 'It is turned off.' }));
  expect([texts('.voice-step-note'), all('button').some((each) => each.textContent.startsWith('Show me'))]).toEqual([['It is turned off.'], false]);
});

test('the yes waits a moment, says which text it is for, and what the main process answers is told', async () => {
  await show(board());
  expect([button('Do it').disabled, button('Guide me').disabled, button('No').disabled]).toEqual([true, true, false]);
  await pass(1000);
  answer = 'The plan changed meanwhile: read it again.';
  await press('Do it');
  await press('Guide me');
  expect(api.approveVoicePlan.mock.calls).toEqual([
    [{ id: 'p', revision: 1, hash: 'h1' }, 'do-it'],
    [{ id: 'p', revision: 1, hash: 'h1' }, 'guide'],
  ]);
  expect(texts('.voice-refusal')).toEqual([answer]);
  await settle(() => {
    button('Do it').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
  });
  expect(api.approveVoicePlan).toHaveBeenCalledTimes(2);
  await press('No');
  await press('Explain');
  expect(acts()).toEqual([{ act: 'stop' }, { act: 'explain-all' }]);
  await tell(board({ plan: plan({ hash: 'h2' }) }));
  expect([texts('.voice-refusal'), button('Do it').disabled]).toEqual([[], true]);
});

test('a long plan is in sight for a yes only once its end was read, and says so again and again', async () => {
  tall(500);
  await show(board());
  await pass(1000);
  expect([button('Do it').disabled, words().includes('scroll to the end to approve')]).toEqual([true, true]);
  expect(api.voicePlanInSight).not.toHaveBeenCalledWith(expect.anything(), true);
  await settle(() => {
    const box = must(all('.voice-plan-text')[0]);
    box.scrollTop = 400;
    box.dispatchEvent(new Event('scroll'));
  });
  await pass(250);
  expect([button('Do it').disabled, api.voicePlanInSight.mock.calls.at(-1)]).toEqual([false, [{ id: 'p', revision: 1, hash: 'h1' }, true]]);
  await tell(board({ plan: plan({ state: 'approved', mode: 'do-it' }) }));
  expect(api.voicePlanInSight.mock.calls.at(-1)).toEqual([{ id: 'p', revision: 1, hash: 'h1' }, false]);
});

test('how it is approved: with a click alone when a step may not come back, and not while it is written again', async () => {
  await show(board({ plan: plan({ answers: 'click', steps: [step(1, { apps: ['Figma'] })] }) }));
  expect(texts('.confirm-note')[0]).toMatch(/^A step may not come back: only a click approves this one\. The steps that use the screen are yours\. It is turned off\./);
  await tell(board({ plan: plan({ whyNoScreen: '', steps: [step(1, { apps: ['Figma'] })] }) }));
  expect(texts('.confirm-note')).toEqual(['Press the microphone and say “do it”, “guide me” or “no”, or click. It waits 30 min more.']);
  await tell(board({ thinking: { by: LOCAL, at: 'change', since: Date.now(), asks: false } }));
  await pass(1000);
  expect([button('Do it').disabled, button('Change…').disabled, texts('[role="status"]')]).toEqual([true, true, ['Local model is writing the plan again…']]);
  await tell(board({ thinking: { by: LOCAL, at: 'explanation', since: Date.now(), asks: false } }));
  expect(button('Do it').disabled).toBe(false);
});

test('what the user wants otherwise is sent as they wrote it', async () => {
  await show(board());
  await press('Change…');
  const field = must(document.querySelector<HTMLInputElement>('.voice-change-plan input'));
  const form = must(document.querySelector<HTMLFormElement>('.voice-change-plan'));
  expect([document.activeElement, button('Change it').disabled]).toEqual([field, true]);
  await settle(() => {
    must(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')).set?.call(field, 'usa Codex');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle(() => {
    form.requestSubmit();
  });
  expect([acts(), all('.voice-change-plan')]).toEqual([[{ act: 'change', wanted: 'usa Codex' }], []]);
});

test('one that is over says how, and can be thought through again when nobody answered', async () => {
  await show(board({ plan: plan({ state: 'expired' }) }));
  expect(texts('.confirm-note')).toEqual(['Nobody answered for half an hour, so this plan can no longer be approved.']);
  await press('Think it through again');
  expect(acts()).toEqual([{ act: 'think-with', provider: 'local' }]);
  await tell(board({ request: '', by: null, plan: plan({ state: 'expired' }) }));
  expect(texts('.voice-plan-foot button')).toEqual([]);
  await tell(board({ plan: plan({ state: 'paused' }) }));
  expect(texts('.voice-plan-foot button')).toEqual(['Go on', 'Stop', 'Change…']);
  await tell(board({ plan: plan({ state: 'done' }) }));
  expect(texts('.confirm-note')).toEqual(['The plan is done.']);
});

test('an explanation has a place of its own, where no link opens and nothing is sent', async () => {
  await show(board({ explanation: { step: 2, source: 'Because.', isUi: false } }));
  expect([texts('.voice-explained h4'), texts('.voice-explained-words p')]).toEqual([["Step 2 explained · the model's words, nothing here can be pressed"], ['Because.']]);
  await tell(board({ explanation: { step: null, source: 'root = x', isUi: true } }));
  const link = must(all('.drawn')[0]);
  const heard = vi.fn<(event: MouseEvent) => void>();
  document.body.addEventListener('click', heard);
  const press2 = new MouseEvent('click', { bubbles: true, cancelable: true });
  await settle(() => {
    link.dispatchEvent(press2);
  });
  expect([press2.defaultPrevented, heard.mock.calls.length, texts('.voice-explained h4')[0]?.startsWith('The plan explained')]).toEqual([true, 0, true]);
  document.body.removeEventListener('click', heard);
});
