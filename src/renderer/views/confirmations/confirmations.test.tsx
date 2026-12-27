// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions in a window: which are shown, with all they say for
// the session in front, the two answers, and that they go when the main process
// says so. The main process is a fake one.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import { ObservableValue } from '../../state/observable';
import { must } from '../../../../testing/must';

const fns = vi.hoisted((): { openInApp: ReturnType<typeof vi.fn>; open: Map<string, unknown>; mode: { project: boolean; session: boolean }; front: unknown } => ({ openInApp: vi.fn(), open: new Map(), mode: { project: false, session: false }, front: null }));
vi.mock('../../app/shell/open-in-app', () => ({ openInApp: fns.openInApp }));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => fns.mode.project, sessionWindow: () => fns.mode.session }));
vi.mock('../../app/shell/state', () => ({ openSessions: fns.open, appValue: () => fns.front }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const question = (id: string, sessionId: string, more: Partial<Confirmation> = {}): Confirmation => ({
  id,
  sessionId,
  from: `Session ${sessionId}`,
  tool: 'run_task',
  title: `Start the task "${id}"`,
  details: [
    { label: 'Command', value: 'npm run build\n&& npm run deploy' },
    { label: 'Folder', value: '/work/app' },
  ],
  askedAt: 0,
  expiresAt: Date.UTC(2026, 0, 5, 10),
  ...more,
});

let front = new ObservableValue<string | null>('s1');
let first: Confirmation[] = [];
let listener: ((open: Confirmation[]) => void) | null = null;
const api = {
  getConfirmations: vi.fn(() => Promise.resolve(first)),
  answerConfirmation: vi.fn(() => Promise.resolve({ ok: true })),
  confirmationInSight: vi.fn(() => Promise.resolve()),
  onConfirmationsChanged: (callback: (open: Confirmation[]) => void) => {
    listener = callback;
    return () => {
      listener = null;
    };
  },
};

const settle = (does: () => unknown = () => {}) =>
  act(async () => {
    does();
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  });
const texts = (selector: string): (string | null)[] => [...document.querySelectorAll(selector)].map((node) => node.textContent);
const button = (name: string): HTMLButtonElement => must([...document.querySelectorAll('button')].find((one) => one.textContent === name));
const tell = (open: Confirmation[]) =>
  settle(() => {
    must(listener)(open);
  });
/** Past the moment in which Allow does not answer, after the cards moved. */
const rest = () =>
  settle(() => {
    vi.advanceTimersByTime(1000);
  });
const install = async () => {
  const page = await import('./install');
  await settle(() => {
    page.installConfirmations();
  });
};
/** The voice's window, as far as its questions go. */
const installVoiceQuestions = async () => {
  const [{ mountIsland }, { VoiceQuestions }] = await Promise.all([import('../../app/mount'), import('../voice/VoiceQuestions')]);
  await settle(() => {
    mountIsland(document.body.appendChild(document.createElement('main')), <VoiceQuestions />, { sync: true });
  });
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  fns.open.clear();
  Object.assign(fns.mode, { project: false, session: false });
  front = new ObservableValue<string | null>('s1');
  fns.front = front;
  first = [question('one', 's1'), question('two', 's2')];
  listener = null;
  Object.assign(window, { api });
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 5, 9, 50, 30) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

test('the question of an app outside Axiboard says all of it at once: there is no session to show', async () => {
  first = [question('one', 'client:c1', { client: 'c1' })];
  await install();
  expect(texts('.confirm-details dt')).toEqual(['Command', 'Folder']);
  expect(texts('.confirm-actions button')).toEqual(["Don't allow", 'Allow']);
});

test('the question of the session in front says all of it; another one says who asks and leads there', async () => {
  await install();
  expect(texts('.confirm-from')).toEqual(['Session s1 asks', 'Session s2 asks']);
  expect(texts('.confirm-title')).toEqual(['Start the task "one"', 'Start the task "two"']);
  expect(texts('.confirm-details dt')).toEqual(['Command', 'Folder']);
  expect(texts('.confirm-details dd')).toEqual(['npm run build\n&& npm run deploy', '/work/app']);
  expect(texts('.confirm-note')).toEqual([`No answer by ${new Date(first[0]?.expiresAt ?? 0).toLocaleTimeString()} (9 min left) counts as a no.`]);
  expect(texts('.confirm-actions button')).toEqual(["Don't allow", 'Allow', 'Show']);
  expect(document.activeElement).toBe(document.body);
  await settle(() => {
    button('Show').click();
  });
  expect(fns.openInApp).toHaveBeenCalledWith({ kind: 'session', sessionId: 's2' });
  expect(texts('.confirm-actions button')).toEqual(["Don't allow", 'Allow', "Don't allow", 'Allow']);
  expect(api.answerConfirmation).not.toHaveBeenCalled();
});

test('the session in front changes, and its question opens', async () => {
  await install();
  await settle(() => {
    front.set('s2');
  });
  expect(texts('.confirm-card .confirm-actions button')).toEqual(['Show', "Don't allow", 'Allow']);
});

test("Allow is a yes and Don't allow a no; the second press of a double click answers nothing", async () => {
  await install();
  await rest();
  await settle(() => {
    button('Allow').click();
  });
  expect(api.answerConfirmation).toHaveBeenLastCalledWith('one', true);
  await settle(() => {
    button("Don't allow").click();
  });
  expect(api.answerConfirmation).toHaveBeenLastCalledWith('one', false);
  await settle(() => {
    button('Allow').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
  });
  expect(api.answerConfirmation).toHaveBeenCalledTimes(2);
});

test("Allow waits a moment after a question appears or the cards move; Don't allow does not", async () => {
  first = [question('one', 's2')];
  await install();
  await rest();
  await tell([question('one', 's2'), question('two', 's1')]);
  expect(button('Allow').disabled).toBe(true);
  await settle(() => {
    button('Allow').click();
  });
  expect(api.answerConfirmation).not.toHaveBeenCalled();
  await settle(() => {
    button("Don't allow").click();
  });
  expect(api.answerConfirmation).toHaveBeenLastCalledWith('two', false);
  await rest();
  expect(button('Allow').disabled).toBe(false);
  await tell([question('two', 's1')]);
  expect(button('Allow').disabled).toBe(true);
});

test('Allow waits for the end of a question that does not fit to have been in sight', async () => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  first = [question('one', 's1')];
  await install();
  await rest();
  expect(button('Allow').disabled).toBe(true);
  expect(texts('.confirm-note')).toEqual(['There is more below: scroll to the end to allow.']);
  const box = must(document.querySelector<HTMLElement>('.confirm-details'));
  const scroll = (to: number) =>
    settle(() => {
      box.scrollTop = to;
      box.dispatchEvent(new Event('scroll'));
    });
  await scroll(200);
  expect(button('Allow').disabled).toBe(true);
  await scroll(600);
  expect(button('Allow').disabled).toBe(false);
  await scroll(0);
  await settle(() => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(button('Allow').disabled).toBe(false);
  expect(texts('.confirm-note')[0]).toMatch(/counts as a no/);
});

/** What the main process is told, in order, each time it is another thing. */
const inSight = (): string[] => api.confirmationInSight.mock.calls.map((args) => `${String(must<readonly unknown[]>(args)[0])} ${String(must<readonly unknown[]>(args)[1])}`).filter((told, at, all) => told !== all[at - 1]);
const byVoice = (id: string, more: Partial<Confirmation> = {}) => question(id, 'user:voice', { from: 'Voice', client: 'Voice', answers: 'voice-or-click', expiresAt: Date.now() + 60_000, ...more });
/** The page looks at its cards every so often. */
const looks = () =>
  settle(() => {
    vi.advanceTimersByTime(250);
  });
/** What is under a point of the window: the card of a question, or what `over` says is over it there. */
function layOut(over: (x: number, y: number) => Element | null = () => null): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 400, 200));
  Object.assign(document, { elementFromPoint: (x: number, y: number) => over(x, y) ?? document.querySelector('.confirm-title') });
}

test('a question of the voice is in its own window alone, and says what is left and that it can be answered by speaking', async () => {
  layOut();
  first = [question('one', 's1'), byVoice('two'), byVoice('three', { answers: 'click' })];
  await install();
  expect(texts('.confirm-from')).toEqual(['Session s1 asks']);
  await installVoiceQuestions();
  expect([texts('.voice-questions .confirm-from'), texts('.confirm-stack .confirm-from')]).toEqual([['Voice asks', 'Voice asks'], ['Session s1 asks']]);
  const notes = () => texts('.voice-questions .confirm-note');
  expect(notes()).toEqual(['No answer in 60 s counts as a no. Press the microphone and say yes or no, or click.', 'No answer in 60 s counts as a no. Only a click answers this one.']);
  await settle(() => {
    vi.advanceTimersByTime(18_000);
  });
  expect(notes()[0]).toBe('No answer in 42 s counts as a no. Press the microphone and say yes or no, or click.');
  await settle(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(notes()[0]).toMatch(/^No answer in 0 s/);
  expect(document.querySelector('.voice-questions [role=timer]')?.textContent).toMatch(/^No answer in 0 s counts as a no\.$/);
});

test('a question of the voice names the keys that open the microphone, once the system gave them to the app', async () => {
  layOut();
  first = [byVoice('two')];
  const shortcut = { keys: 'Ctrl+Alt+KeyV', isOn: true, problem: null };
  const listening = vi.fn(() => Promise.resolve({ shortcut }));
  Object.assign(api, { getListening: listening });
  await installVoiceQuestions();
  expect(texts('.voice-questions .confirm-note')).toEqual(['No answer in 60 s counts as a no. Press Ctrl+Alt+V and say yes or no, or click.']);
  Object.assign(api, { getListening: undefined });
});

test('while a question of the voice is in sight the main process is told so, again and again, and once when it goes', async () => {
  layOut();
  first = [byVoice('two')];
  await installVoiceQuestions();
  expect(inSight().at(-1)).toBe('two true');
  api.confirmationInSight.mockClear();
  await settle(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(api.confirmationInSight.mock.calls).toEqual(Array.from({ length: 4 }, () => ['two', true]));
  await tell([]);
  await settle(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(api.confirmationInSight).toHaveBeenCalledTimes(5);
  expect(inSight()).toEqual(['two true', 'two false']);
});

test('of a question that nothing said can answer, the main process is told nothing', async () => {
  layOut();
  fns.open.set('s1', {});
  first = [question('one', 's1'), byVoice('two', { answers: 'click' })];
  await installVoiceQuestions();
  await looks();
  expect(inSight()).toEqual([]);
});

test('a question under a dialog, or in part outside the window, is not in sight', async () => {
  const dialog = document.createElement('div');
  document.body.append(dialog);
  /** From which point on, to the right and down, the dialog is over it. */
  let from = { x: 0, y: 0 };
  layOut((x, y) => (x > from.x && y > from.y ? dialog : null));
  first = [byVoice('one')];
  await installVoiceQuestions();
  await looks();
  expect(inSight()).toEqual([]);
  from = { x: 500, y: 300 };
  await looks();
  expect(inSight()).toEqual(['one true']);
  from = { x: 400, y: 280 };
  await looks();
  expect(inSight()).toEqual(['one true', 'one false']);
  from = { x: 500, y: 300 };
  await looks();
  Object.assign(document, { elementFromPoint: () => null });
  await looks();
  expect(inSight()).toEqual(['one true', 'one false', 'one true', 'one false']);
});

test('a question that does not fit is in sight once its end was, and only in a window the user can see', async () => {
  layOut();
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  first = [byVoice('one')];
  await installVoiceQuestions();
  await looks();
  expect(inSight()).toEqual([]);
  const box = must(document.querySelector<HTMLElement>('.confirm-details'));
  await settle(() => {
    box.scrollTop = 600;
    box.dispatchEvent(new Event('scroll'));
  });
  await looks();
  expect(inSight()).toEqual(['one true']);
  visibility.mockReturnValue('hidden');
  await looks();
  visibility.mockReturnValue('visible');
  await looks();
  expect(inSight()).toEqual(['one true', 'one false', 'one true']);
});

test('a question answered elsewhere or out of time goes, and a late first read does not bring it back', async () => {
  let read: (open: Confirmation[]) => void = () => {};
  api.getConfirmations.mockImplementationOnce(
    () =>
      new Promise<Confirmation[]>((resolve) => {
        read = resolve;
      }),
  );
  await install();
  await tell([question('three', 's1')]);
  await settle(() => {
    read(first);
  });
  expect(texts('.confirm-title')).toEqual(['Start the task "three"']);
  await tell([]);
  expect(document.querySelector('.confirm-stack')?.childElementCount).toBe(0);
});

test('a window of one session or project shows the questions of its own sessions only', async () => {
  for (const mode of ['session', 'project'] as const) {
    vi.resetModules();
    document.body.innerHTML = '';
    Object.assign(fns.mode, { project: false, session: false, [mode]: true });
    fns.open.set('s2', {});
    await install();
    expect(texts('.confirm-from')).toEqual(['Session s2 asks']);
  }
});

test('a window without the questions in its api shows nothing', async () => {
  Object.assign(window, { api: undefined });
  await install();
  expect(document.querySelector('.confirm-stack')?.childElementCount).toBe(0);
});
