// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of the voice on a device: all of it to read, the yes to the text that
// is shown, and what can be done with the plan and with each step.
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { VoiceWholeBoard, VoiceWholePlan, VoiceWholeStep } from '@axiboard/shared/remote/dto-voice-plan';
import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import VoiceRoute from '@/app/voice';
import { queryClient } from '@/remote/query';
import { barText, thinkingText } from '../words';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
const mockPush = jest.fn();
jest.mock('@/components/voice/VoiceSaid', () => ({ VoiceSaid: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('expo-router', () => ({ router: { push: (href: unknown) => mockPush(href) }, Stack: { Screen: () => null }, usePathname: () => '/' }));
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => true,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

const CLAUDE = { label: 'Claude Code', model: 'opus', effort: 'high', isLocal: false };
const EXACT = { id: 'p', revision: 2, hash: 'h' };
const step = (change: Partial<VoiceWholeStep> = {}): VoiceWholeStep => ({ id: 'step-1', text: 'Write the tests', marks: [], apps: [], never: [], state: 'waiting', isYours: false, isNew: false, note: '', sessions: [], ...change });
const plan = (change: Partial<VoiceWholePlan> = {}): VoiceWholePlan => ({
  ...EXACT,
  state: 'proposed',
  mode: null,
  expiresAt: 0,
  whyNoScreen: '',
  goal: 'Tests for the page',
  steps: [step(), step({ id: 'step-2', text: 'Run them' })],
  risks: [],
  touches: [],
  alternatives: [],
  questions: [],
  added: [],
  gone: [],
  ...change,
});
const board = (change: Partial<VoiceWholeBoard> = {}): VoiceWholeBoard => ({ request: 'do the tests', thinking: null, by: CLAUDE, sent: 1, problem: null, others: [], plan: plan(), explanation: null, ...change });

let now: VoiceWholeBoard | null;
let refusal: string | null;
const acts = () => mockRequest.mock.calls.filter(([method]) => method === 'act-on-voice-plan').map(([, params]) => params?.[0]);
const yeses = () => mockRequest.mock.calls.filter(([method]) => method === 'approve-voice-plan').map(([, params]) => params);
const mounted: ReturnType<typeof createRoot>[] = [];
const wait = (ms = 15) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function show(next: VoiceWholeBoard | null) {
  now = next;
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={queryClient}>
        <VoiceRoute />
      </QueryClientProvider>,
    );
  });
  await wait();
  const pressing = async (pressed: Promise<boolean>) => {
    const was = await pressed;
    await wait();
    return was;
  };
  return {
    all: () => textsOf(renderer).join('\n'),
    press: (label: string) => pressing(pressText(renderer, label)),
    pressOn: (label: string) => pressing(pressLabel(renderer, label)),
    write: (text: string) =>
      act(async () => {
        renderer.container.queryAll((node) => node.type === 'TextInput')[0]?.props.onChangeText?.(text);
      }),
  };
}

beforeEach(() => {
  refusal = null;
  mockPush.mockClear();
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method) => {
    if (method === 'get-voice') return { isListening: false, doing: null, board: null };
    return method === 'get-voice-board' ? now : { error: refusal };
  });
});
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  queryClient.clear();
});

describe('a plan that waits for the yes', () => {
  it('is read whole: what each step does and starts, what it may break, and what is new or gone', async () => {
    const sessions = [{ details: [{ label: 'Prompt', value: 'Write them all' }], sessionId: null, state: null }];
    const steps = [step({ marks: ['overwrites', 'other'], apps: ['Numbers', 'Terminal'], never: [{ app: 'Terminal', why: 'It can run commands.' }], isNew: true, note: 'Look first.', sessions }), step({ id: 'step-2', text: 'Two', sessions: [...sessions, ...sessions] })];
    const page = await show(board({ plan: plan({ steps, risks: ['It may take long'], questions: ['Which colour?'], added: ['Which colour?'], gone: ['The old one'] }) }));
    for (const words of [
      'Tests for the page',
      '1. Write the tests',
      'New · Overwrites · other · Uses the screen of “Numbers” · Uses the screen of “Terminal”',
      'Axiboard never uses “Terminal”: this step is yours. It can run commands.',
      'Look first.',
      'It starts a session',
      'Write them all',
      'It starts 2 sessions, together',
      'What may go wrong',
      '• It may take long',
      '• Which colour? (new)',
      'The old one',
      'One text left the computer',
    ])
      expect(page.all()).toContain(words);
    expect(page.all()).toContain('When its turn comes it asks once more');
  });

  it('is approved as the text that is here, and not by a tap that comes as it changes', async () => {
    const page = await show(board());
    expect(await page.press('Do it')).toBe(false);
    await wait(1050);
    await page.press('Do it');
    await page.press('Guide me');
    expect(yeses()).toEqual([
      [EXACT, 'do-it'],
      [EXACT, 'guide'],
    ]);
    refusal = 'The plan changed meanwhile: read it again.';
    await page.press('Do it');
    expect(page.all()).toContain('The plan changed meanwhile: read it again.');
    mockRequest.mockRejectedValueOnce(new Error('Not connected'));
    await page.press('No');
    expect(page.all()).toContain('Not connected');
  });

  it('is explained, changed in words of the user, and loses a step', async () => {
    const page = await show(board({ others: [{ provider: 'codex', label: 'Codex' }] }));
    await page.pressOn('Explain the plan');
    await page.pressOn('Explain step 2');
    await page.pressOn('Take out step 2');
    await page.press('Ask Codex');
    await page.press('Change…');
    await page.write(' ');
    await page.press('Change it');
    await page.write('only one step');
    await page.press('Change it');
    expect(acts()).toEqual([{ act: 'explain-all' }, { act: 'explain', step: 2 }, { act: 'remove-step', plan: EXACT, stepId: 'step-2' }, { act: 'think-with', provider: 'codex' }, { act: 'change', wanted: 'only one step' }]);
    expect(page.all()).not.toContain('Change it');
  });

  it('says why the steps on the screen are for the user', async () => {
    const page = await show(board({ plan: plan({ steps: [step({ apps: ['Numbers'] })], whyNoScreen: 'It is turned off.' }) }));
    expect(page.all()).toContain('The steps that use the screen are yours. It is turned off.');
    expect(page.all()).not.toContain('Take out');
  });
});

describe('a plan that is being carried out', () => {
  it('is paused and stopped, and each step is done, tried again or opened', async () => {
    const sessions = [
      { details: [], sessionId: 's 1', state: 'working' },
      { details: [], sessionId: 's2', state: 'odd' },
    ];
    const page = await show(board({ plan: plan({ state: 'approved', steps: [step({ state: 'done' }), step({ id: 'step-2', isYours: true }), step({ id: 'step-3', state: 'failed' }), step({ id: 'step-4', state: 'running', sessions })] }) }));
    await page.pressOn('Pause the plan');
    await page.pressOn('Step 2 is done');
    await page.pressOn('Try step 3 again');
    await page.pressOn('Stop the plan');
    expect(acts()).toEqual([{ act: 'pause' }, { act: 'step-done', plan: EXACT, stepId: 'step-2' }, { act: 'try-again' }, { act: 'stop' }]);
    await page.press('Open');
    expect(mockPush).toHaveBeenCalledWith('/session/s%201');
    expect(page.all()).toMatch(/Yours to do, at the computer[\s\S]*Not done[\s\S]*At work[\s\S]*odd/);
  });

  it('goes on after a pause, and has nothing to press once it is over', async () => {
    const page = await show(board({ plan: plan({ state: 'paused' }) }));
    await wait(1050);
    await page.press('Go on');
    expect(acts()).toEqual([{ act: 'resume' }]);
    await act(async () => {
      now = board({ plan: plan({ state: 'done' }) });
      await queryClient.invalidateQueries({ queryKey: ['voice'] });
    });
    await wait();
    expect(page.all()).toContain('The plan is done.');
    expect(page.all()).not.toMatch(/Go on|Stop|Explain/);
  });
});

describe('what is thought of', () => {
  it('is cancelled, and holds the yes to the text that goes away', async () => {
    const page = await show(board({ thinking: { by: CLAUDE, at: 'change', asks: false } }));
    await wait(1050);
    expect(await page.press('Do it')).toBe(false);
    expect(page.all()).not.toContain('Change…');
    await page.press('Cancel');
    expect(acts()).toEqual([{ act: 'cancel-thinking' }]);
  });

  it('that did not come is asked again, or of another one', async () => {
    const page = await show(board({ plan: null, by: null, problem: 'It took too long.', others: [{ provider: 'codex', label: 'Codex' }] }));
    await page.press('Try again');
    await page.press('Ask Codex');
    expect(acts()).toEqual([{ act: 'think-again' }, { act: 'think-with', provider: 'codex' }]);
  });

  it('shows an explanation in words, or opens the one that is drawn', async () => {
    const page = await show(board({ explanation: { step: null, source: 'Because of this.', isUi: false } }));
    expect(page.all()).toMatch(/The plan explained · the model's words\nBecause of this\./);
    await act(async () => {
      now = board({ explanation: { step: 1, source: 'root = Card()', isUi: true } });
      await queryClient.invalidateQueries({ queryKey: ['voice'] });
    });
    await wait();
    await page.press('Show');
    expect(mockPush).toHaveBeenCalledWith('/genui');
  });

  it('is told of as what this device can answer', () => {
    const thinking = { by: CLAUDE, at: 'plan' as const, asks: true };
    expect(thinkingText(thinking, true)).toBe('Nothing has left the computer: Claude Code waits for your yes.');
    expect(barText({ thinking, by: null, sent: 0, hasProblem: false, plan: null }, true)).toBe('The voice waits for your yes');
    expect(barText({ thinking: null, by: null, sent: 0, hasProblem: false, plan: { id: 'p', state: 'proposed', goal: '', steps: [] } }, true)).toBe('A plan waits for your yes');
  });
});

it('with no plan it says how one is asked for', async () => {
  expect((await show(null)).all()).toContain('No plan now. Ask the voice to think a task through.');
});
