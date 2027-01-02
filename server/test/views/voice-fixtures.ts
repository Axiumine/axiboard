// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the voice share: made-up turns, a plan and its board, and a view of the voice drawn over them.
import type { VoiceTurn } from '../../../src/common/ipc/voice-api';
import type { VoiceBoard, VoicePlan, VoicePlanStep } from '../../../src/common/ipc/voice-plan-api';
import { VIEWS } from '../../src/views/voice/index';
import { createFakeLink, type FakeLink, type FakeLinkOptions } from '../support/fake-link';
import { renderView, type Rendered, type RenderOptions } from '../support/render-view';

const [VOICE] = VIEWS;

export const turn = (id: number, more: Partial<VoiceTurn> = {}): VoiceTurn => ({ id, said: `phrase ${id}`, action: '', name: '', outcome: `outcome ${id}`, state: 'done', card: null, ...more });

export const choice = (id: number): VoiceTurn =>
  turn(id, {
    said: 'open the refactor',
    action: 'Open',
    name: 'Refactor',
    outcome: 'Which one?',
    state: 'asks',
    card: {
      title: 'Sessions',
      isChoice: true,
      rows: [
        { text: 'Open', name: 'Refactor A' },
        { text: 'Open', name: 'Refactor B', detail: 'orders' },
      ],
    },
  });

export const step = (id: string, more: Partial<VoicePlanStep> = {}): VoicePlanStep => ({ id, text: `do ${id}`, marks: [], apps: [], never: [], state: 'waiting', isYours: false, isNew: false, note: '', where: null, sessions: [], ...more });

const STEPS: readonly VoicePlanStep[] = [step('s1', { marks: ['publishes'], apps: ['Mail'], never: [{ app: 'Bank', why: 'It moves money.' }], isNew: true, sessions: [{ details: [{ label: 'CLI', value: 'Claude Code' }], sessionId: null, state: null }] }), step('s2', { isYours: true, note: 'Look at it twice.' })];

export const plan = (more: Partial<VoicePlan> = {}): VoicePlan => ({
  id: 'p1',
  revision: 1,
  hash: 'h1',
  state: 'proposed',
  mode: null,
  answers: 'click',
  expiresAt: Date.now() + 20 * 60_000,
  whyNoScreen: 'A server has no screen.',
  goal: 'Tidy the orders',
  steps: STEPS,
  risks: ['It may break'],
  touches: ['The orders'],
  alternatives: [],
  questions: [],
  added: ['It may break'],
  gone: ['The old step'],
  ...more,
});

export const board = (more: Partial<VoiceBoard> = {}): VoiceBoard => ({
  request: 'tidy the orders',
  thinking: null,
  by: { provider: 'codex', label: 'Codex', model: 'gpt', effort: 'high' },
  sent: ['the text that left'],
  problem: null,
  isInOtherLanguage: false,
  others: [{ provider: 'claude', label: 'Claude Code' }],
  plan: plan(),
  explanation: null,
  ...more,
});

/** What the engine answers while nothing was said. */
const QUIET = {
  'get-voice-turns': [],
  'get-voice-board': null,
  'say-to-voice': undefined,
  'pick-for-voice': undefined,
  'voice-list-in-sight': undefined,
  'stop-voice-thinking': undefined,
  'voice-plan-in-sight': undefined,
  'approve-voice-plan': '',
  'act-on-voice-plan': '',
};

export function voiceLink(computer: FakeLinkOptions['computer'] = {}, changes: readonly unknown[] = []): FakeLink {
  return createFakeLink({ 'get-session-changes': changes, 'undo-session-change': { ok: true } }, { computer: { ...QUIET, ...computer } });
}

export function openVoice(link: FakeLink, options: RenderOptions = {}): Promise<Rendered> {
  if (!VOICE) throw new Error('no view of the voice');
  return renderView(VOICE, {}, link, { width: 110, height: 40, ...options });
}

export const wait = (screen: Pick<Rendered, 'run'>, ms: number): Promise<void> => screen.run(() => new Promise((resolve) => setTimeout(resolve, ms)));
