// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice for the terminal of Axiboard Server, which is this computer with no page: what a window asks for Settings,
// the panel and the board (ipc/voice.ts, voice-plan.ts, listening.ts, local-model.ts), whose handlers refuse a caller
// with no page (ipc/app-page.ts), with the same arguments and answers. Nothing is taken out of an answer, as this is the
// user's own computer: a file keeps its path. What is typed counts as what a paired device says: it answers no question
// and is no yes (voice/levels.ts). A line of a list and the yes to a plan are presses, which the terminal takes only by
// its rules for a key.
import type { SpeechEngines } from '../../common/ipc/listening-api';
import type { LocalModelState, ModelTry } from '../../common/ipc/local-model-api';
import type { VoiceTurn } from '../../common/ipc/voice-api';
import type { AllowedThinker, VoiceBoard } from '../../common/ipc/voice-plan-api';
import { messageOf } from '../../common/unknown-values';
import type { EngineChoices } from '../ipc/listening';
import { MAX_CHARS } from '../ipc/voice';
import { actIn, NOT_DONE, type Thinkers } from '../ipc/voice-plan';
import type { ModelSetup } from '../local-model/setup';
import type { Exact, Mode, PlanProposals } from '../manage/plan-proposals';
import type { Board } from '../reasoning/board';
import type { PlanActs } from '../reasoning/plan-acts';
import type { Immediate } from '../voice/immediate';
import type { Thinking } from '../voice/thinking';

/** The number the terminal shows a list or a plan as: it is the only one there, and no page has this number. */
const TERMINAL = 0;

interface ComputerVoiceDeps {
  immediate: Pick<Immediate, 'turns' | 'said' | 'pick' | 'listInSight' | 'stopThinking' | 'dropList'>;
  thinking: Pick<Thinking, 'warm'>;
  plans: Pick<PlanProposals, 'inSight'>;
  board: Pick<Board, 'view' | 'windowClosed'>;
  acts: Pick<PlanActs, 'approve' | 'act'>;
  thinkers: Thinkers;
  commands: { answer(id: number, isDone: unknown): void };
  engines: EngineChoices;
  /** Before the engines change: always listening that does not hear now does not begin with what comes next. */
  keepClosed: () => Promise<void>;
  saveSettings: (patch: Record<string, unknown>) => Promise<unknown>;
  setup: Pick<ModelSetup, 'state' | 'download' | 'cancel' | 'tryIt'>;
}

/** Why it was not done, or null. */
interface Done {
  error: string | null;
}

/** What the panel of the voice asks. */
const talkOf = ({ immediate, thinking, board }: ComputerVoiceDeps) => ({
  /** What the user typed, which began at `startedAt`. Over when it is done, or they are asked. */
  say: async (text: string, startedAt: number): Promise<void> => {
    const said = text.trim().slice(0, MAX_CHARS);
    if (said) await immediate.said(said, startedAt, 'device');
  },
  /** A press on a line of the list of a turn; false when it is no longer there to choose from. */
  pick: (turn: number, place: number): Promise<boolean> => immediate.pick(turn, place, 'hand'),
  turns: (): VoiceTurn[] => immediate.turns(),
  listInSight: (turn: number, isInSight: boolean): void => {
    immediate.listInSight(turn, TERMINAL, isInSight);
  },
  stopThinking: (): void => {
    immediate.stopThinking();
  },
  /** The view of the voice is open: the model is read before something is asked of it. */
  opened: (): void => {
    void thinking.warm();
  },
  /** It is closed: a list is no longer there to choose from, and a board with nothing at work or to answer goes. */
  closed: (): void => {
    immediate.dropList();
    board.windowClosed();
  },
});

/** What the board of the plan asks, and the answer to a command of the app. */
const planOf = ({ board, plans, acts, thinkers, commands }: ComputerVoiceDeps) => ({
  board: (): VoiceBoard | null => board.view(),
  planInSight: (exact: Exact, isInSight: boolean): void => {
    plans.inSight(exact, TERMINAL, isInSight);
  },
  /** The yes, a press, to the text that is shown; '' when it is approved, else why not. */
  approve: (exact: Exact, mode: Mode): string => acts.approve(exact, mode),
  act: async (value: unknown): Promise<string> => {
    const act = actIn(value);
    return act ? acts.act(act) : NOT_DONE;
  },
  thinkers: (): AllowedThinker[] => thinkers.allowed(),
  disallow: (provider: string): void => {
    thinkers.disallow(provider);
  },
  /** Whether a command of the app that was asked for ('app-command-asked') was done. */
  answerCommand: (id: number, isDone: unknown): void => {
    commands.answer(id, isDone);
  },
});

/** What Settings asks of the engines of dictation, which the phones use here. */
const speechOf = ({ engines, keepClosed, saveSettings }: ComputerVoiceDeps) => ({
  speech: (): Promise<SpeechEngines> => engines.status(),
  downloadEngine: async (id: string): Promise<Done> => {
    await keepClosed();
    return { error: await engines.download(id) };
  },
  cancelDownload: (id: string): void => {
    engines.cancel(id);
  },
  deleteEngine: async (id: string): Promise<Done> => {
    await keepClosed();
    return { error: await engines.remove(id).then(() => null, messageOf) };
  },
  /** As a phone chooses one (remote-speech.ts). */
  useEngine: async (id: string): Promise<Done> => {
    const engine = (await engines.status()).engines.find((one) => one.id === id);
    if (!engine) return { error: 'The computer has no such engine.' };
    if (engine.state !== 'ready' && !engine.sharedBy) return { error: 'Download it first.' };
    await keepClosed();
    // What is missing to use another app's model is small, and it is chosen once that has come.
    if (engine.sharedBy) return { error: await engines.download(id) };
    await saveSettings({ voiceEngine: id });
    return { error: null };
  },
});

/** What Settings asks of the local model. */
const modelOf = ({ setup }: ComputerVoiceDeps) => ({
  localModel: (): Promise<LocalModelState> => setup.state(),
  downloadModel: (name: string): Promise<void> => setup.download(name),
  cancelModelDownload: (): void => {
    setup.cancel();
  },
  tryModel: (): Promise<ModelTry> => setup.tryIt(),
});

export type ComputerVoice = ReturnType<typeof talkOf> & ReturnType<typeof planOf> & ReturnType<typeof speechOf> & ReturnType<typeof modelOf>;

export const createComputerVoice = (deps: ComputerVoiceDeps): ComputerVoice => ({ ...talkOf(deps), ...planOf(deps), ...speechOf(deps), ...modelOf(deps) });
