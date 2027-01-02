// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of the voice for a paired device: all of it to read, and the same
// buttons the window of the voice has. A yes is for the text the device shows,
// by its hash, and a press, never words (remote-voice-said.ts).
//
// Who a device belongs to is known by what any program of the user could write,
// so a plan that it approves, or has go on, takes a yes of its own for the
// screen: at the computer, or signed by a phone (reasoning/plan-acts.ts,
// app/screen-control-wiring.ts). Each field that goes is named here, one by one.
import type { VoiceBoard, VoicePlan, VoicePlanStep, VoiceThinker } from '../common/ipc/voice-plan-api';
import type { VoiceThinkerDto } from '../../shared/src/remote/dto-voice';
import type { VoicePlanExact, VoiceWholeBoard, VoiceWholePlan, VoiceWholeStep } from '../../shared/src/remote/dto-voice-plan';
import { emit, type Sink } from './broadcast';
import { actIn } from './ipc/voice-plan';
import type { PlanActs } from './reasoning/plan-acts';
import { allow } from './remote-api';
import { fields, isInt, isPlainObject, isString, oneOf } from './remote-checks';

export interface PlanFromDevicesDeps {
  board: { view(): VoiceBoard | null };
  acts: Pick<PlanActs, 'approveFromDevice' | 'actFromDevice'>;
  addSink: (sink: Sink) => unknown;
}

const NOT_DONE = 'It was not done.';

const thinkerOf = ({ provider, label, model, effort }: VoiceThinker): VoiceThinkerDto => ({ label, model, effort, isLocal: provider === 'local' });

const stepOf = ({ id, text, marks, apps, never, state, isYours, isNew, note, sessions }: VoicePlanStep): VoiceWholeStep => ({
  id,
  text,
  marks: [...marks],
  apps: [...apps],
  never: never.map(({ app, why }) => ({ app, why })),
  state,
  isYours,
  isNew,
  note,
  sessions: sessions.map((session) => ({ details: session.details.map(({ label, value }) => ({ label, value })), sessionId: session.sessionId, state: session.state })),
});

const planOf = ({ id, revision, hash, state, mode, expiresAt, whyNoScreen, goal, steps, risks, touches, alternatives, questions, added, gone }: VoicePlan): VoiceWholePlan => ({
  id,
  revision,
  hash,
  state,
  mode,
  expiresAt,
  whyNoScreen,
  goal,
  steps: steps.map(stepOf),
  risks: [...risks],
  touches: [...touches],
  alternatives: [...alternatives],
  questions: [...questions],
  added: [...added],
  gone: [...gone],
});

const boardOf = ({ request, thinking, by, sent, problem, others, plan, explanation }: VoiceBoard): VoiceWholeBoard => ({
  request,
  thinking: thinking && { by: thinkerOf(thinking.by), at: thinking.at, asks: thinking.asks },
  by: by && thinkerOf(by),
  sent: sent.length,
  problem,
  others: others.map(({ provider, label }) => ({ provider, label })),
  plan: plan && planOf(plan),
  explanation: explanation && { step: explanation.step, source: explanation.source, isUi: explanation.isUi },
});

const isExact = fields({ id: isString(64), revision: isInt(1, Number.MAX_SAFE_INTEGER), hash: isString(200) }, ['id', 'revision', 'hash']);

/** Let the paired devices read, approve and change the plan. */
export function offerPlan({ board, acts, addSink }: PlanFromDevicesDeps): void {
  const now = (): VoiceWholeBoard | null => {
    const view = board.view();
    return view && boardOf(view);
  };
  let told = JSON.stringify(now());
  addSink((channel) => {
    if (channel !== 'voice-board-changed') return;
    const next = JSON.stringify(now());
    if (next === told) return;
    told = next;
    emit('voice-changed');
  });

  const answered = (why: string): { error: string | null } => ({ error: why || null });
  allow('get-voice-board', [], { local: true, run: now });
  allow('approve-voice-plan', [isExact, oneOf('do-it', 'guide')], {
    local: true,
    run: (_client: unknown, { id, revision, hash }: VoicePlanExact, mode: 'do-it' | 'guide') => answered(acts.approveFromDevice({ id, revision, hash }, mode)),
  });
  allow('act-on-voice-plan', [isPlainObject], {
    local: true,
    run: async (_client: unknown, value: unknown) => {
      const act = actIn(value);
      return answered(act ? await acts.actFromDevice(act) : NOT_DONE);
    },
  });
}
