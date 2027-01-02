// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice of an older computer on a device: its board, which is there to be
// looked at, the bar that leads to it, and nothing at all with one from before it
// (plan.test.tsx has the board of a newer one).
import { act, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { VoiceBoardDto, VoiceNowDto, VoicePlanDto, VoiceStepDto } from '@axiboard/shared/remote/dto-voice';
import { pressText, textsOf } from '@/activity/testing/press';
import VoiceRoute from '@/app/voice';
import { VoiceBar, useVoiceBar } from '@/components/voice/VoiceBar';
import { VoiceNow } from '@/components/voice/VoiceNow';
import { queryClient } from '@/remote/query';
import { barText, PLAN_TEXT, sentText, stepState, thinkingText, voiceText, whoWrote } from '../words';

let mockOffered = true;
let mockState = 'online';
let mockPath = '/';
const mockPush = jest.fn();
const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: (method: string) => mockOffered && method !== 'get-voice-board' && method !== 'say-to-voice',
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: mockState } }),
}));
jest.mock('expo-router', () => ({ router: { push: (href: unknown) => mockPush(href) }, Stack: { Screen: () => null }, usePathname: () => mockPath }));
jest.mock('@/components/voice/VoiceSaid', () => ({ VoiceSaid: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

const CLAUDE = { label: 'Claude Code', model: 'opus', effort: 'high', isLocal: false };
const LOCAL = { label: 'Local model', model: 'small:4b', effort: '', isLocal: true };
const step = (change: Partial<VoiceStepDto> = {}): VoiceStepDto => ({ text: 'Write the tests', apps: [], state: 'waiting', isYours: false, ...change });
const plan = (change: Partial<VoicePlanDto> = {}): VoicePlanDto => ({ id: 'p1', state: 'approved', goal: 'Tests for the page', steps: [step()], ...change });
const board = (change: Partial<VoiceBoardDto> = {}): VoiceBoardDto => ({ thinking: null, by: CLAUDE, sent: 1, hasProblem: false, plan: plan(), ...change });

let now: VoiceNowDto;
let refusal: string | null;
const mounted: ReturnType<typeof createRoot>[] = [];
beforeEach(() => {
  mockOffered = true;
  mockState = 'online';
  mockPath = '/';
  mockPush.mockClear();
  now = { isListening: false, doing: null, board: board() };
  refusal = null;
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method) => (method === 'get-voice' ? now : { error: refusal }));
});
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  queryClient.clear();
});

const settle = async () => {
  for (let turn = 0; turn < 3; turn++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
};
async function draw(node: ReactNode) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);
  });
  await settle();
  return {
    texts: () => textsOf(renderer),
    all: () => textsOf(renderer).join('\n'),
    press: async (label: string) => {
      const isPressed = await pressText(renderer, label);
      await settle();
      return isPressed;
    },
    buttons: () => renderer.container.queryAll((n) => n.props.accessibilityRole === 'button').map((n) => n.props.accessibilityLabel as unknown),
  };
}
function Bar() {
  const text = useVoiceBar();
  return text === null ? null : <VoiceBar text={text} atBottom />;
}
const asked = (method: string) => mockRequest.mock.calls.filter(([name]) => name === method).map(([, params]) => params);

describe('the board on a device', () => {
  it('shows the goal, each step with how far it is, who thought of it and how much left the computer', async () => {
    now = { isListening: true, doing: 'working', board: board({ plan: plan({ steps: [step({ state: 'done' }), step({ text: null, apps: ['Notes', 'Mail'], state: 'running' }), step({ text: 'Read it' })] }) }) };
    const { all } = await draw(<VoiceRoute />);
    expect(all()).toContain('Listening · At work');
    for (const words of ['Tests for the page', 'Write the tests\nDone', 'Uses the screen of Notes, Mail\nAt work', 'Read it', 'Thought through by Claude Code (opus, high).', 'One text left the computer for it: read it there.']) expect(all()).toContain(words);
  });

  it('can be paused and stopped while it is carried out, and in no state approved or gone on with', async () => {
    const tab = await draw(<VoiceRoute />);
    expect(tab.buttons()).toEqual(['Pause the plan', 'Stop the plan']);
    await tab.press('Pause');
    await tab.press('Stop');
    expect([asked('pause-voice-plan'), asked('stop-voice-plan')]).toEqual([[['p1']], [['p1']]]);
    for (const [state, buttons] of [
      ['paused', ['Stop the plan']],
      ['proposed', []],
      ['done', []],
      ['stopped', []],
      ['expired', []],
    ] as const) {
      now = { ...now, board: board({ plan: plan({ state }) }) };
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ['voice'] });
      });
      await settle();
      expect([state, tab.buttons()]).toEqual([state, buttons]);
      expect(tab.texts()).toContain(PLAN_TEXT[state]);
    }
  });

  it('says why the computer did not stop it, also when it did not answer', async () => {
    refusal = 'The plan is not as it was. Look at it again.';
    const tab = await draw(<VoiceRoute />);
    await tab.press('Stop');
    expect(tab.texts()).toContain(refusal);
    mockRequest.mockImplementation(async (method) => {
      if (method === 'get-voice') return now;
      throw new Error('Not connected');
    });
    await tab.press('Stop');
    expect(tab.texts()).toContain('Not connected');
  });

  it('says who thinks, that something went wrong, and that there is no plan', async () => {
    now = { isListening: false, doing: 'thinking', board: board({ plan: null, by: null, sent: 0, hasProblem: true, thinking: { by: LOCAL, at: 'plan', asks: false } }) };
    const { all } = await draw(<VoiceRoute />);
    expect(all()).toBe(['Thinking', 'Local model is thinking the task through…', 'Something did not go well: see what at the computer.', 'Nothing left the computer for it.'].join('\n'));
    now = { isListening: false, doing: null, board: null };
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['voice'] });
    });
    await settle();
    expect(all()).toBe('Off\nNo plan now. Ask the voice, at the computer, to think a task through.');
  });

  it('is not asked of a computer from before it, nor shown once the connection is lost', async () => {
    mockOffered = false;
    const old = await draw(
      <>
        <VoiceRoute />
        <Bar />
        <VoiceNow />
      </>,
    );
    expect([old.texts(), mockRequest.mock.calls]).toEqual([['This computer has no voice to look at, or it is not connected.'], []]);
    mockOffered = true;
    queryClient.setQueryData(['voice'], now);
    mockState = 'connecting';
    expect((await draw(<Bar />)).texts()).toEqual([]);
  });
});

describe('the ways to the board', () => {
  it('are a bar under the screens while a plan is open, but on its own, and a row in the settings', async () => {
    const bar = await draw(<Bar />);
    expect(bar.texts()).toEqual(['A plan is being carried out', 'Show']);
    await bar.press('Show');
    const row = await draw(<VoiceNow />);
    expect(row.texts()).toEqual(['Now', 'Show the board', 'Off']);
    await row.press('Show the board');
    expect(mockPush.mock.calls).toEqual([['/voice'], ['/voice']]);
    mockPath = '/voice';
    expect((await draw(<Bar />)).texts()).toEqual([]);
  });

  it('say what there is, and nothing once the plan is over', () => {
    const thinking = (asks: boolean) => board({ thinking: { by: CLAUDE, at: 'change', asks } });
    expect([null, board({ plan: null }), thinking(false), thinking(true)].map((each) => barText(each))).toEqual([null, null, 'The voice is thinking', 'The voice waits for your yes, at the computer']);
    expect((['proposed', 'paused', 'done', 'stopped', 'expired'] as const).map((state) => barText(board({ plan: plan({ state }) })))).toEqual(['A plan waits for your yes, at the computer', 'The plan is paused', null, null, null]);
    expect(barText(board({ plan: plan({ steps: [step({ isYours: true })] }) }))).toBe('A step of the plan is yours to do');
  });
});

describe('the words', () => {
  it('are the computer’s, with where a thing is done', () => {
    expect([voiceText({ isListening: false, doing: null, board: null }), voiceText({ isListening: true, doing: null, board: null })]).toEqual(['Off', 'Listening']);
    expect([stepState(step({ isYours: true })), stepState(step({ isYours: true, state: 'failed' })), stepState(step())]).toEqual(['Yours to do, at the computer', 'Not done: see why at the computer', '']);
    expect(thinkingText({ by: CLAUDE, at: 'plan', asks: true })).toBe('Nothing has left the computer: Claude Code waits for your yes there.');
    expect([whoWrote(null), whoWrote(LOCAL), whoWrote({ ...CLAUDE, model: '', effort: '' })]).toEqual(['Made while you talked, by the local model.', 'Thought through by the local model (small:4b).', 'Thought through by Claude Code.']);
    expect([sentText(0), sentText(3)]).toEqual(['Nothing left the computer for it.', '3 texts left the computer for it: read them there.']);
  });
});
