// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board of the voice, put together with the app: who thinks a task through,
// the plan it becomes and what carries it out (src/main/reasoning).

import { setTimeout as sleep } from 'node:timers/promises';
import type { WebContents } from 'electron';
import type { Answers } from '../../common/ipc/confirmations-api';
import { fieldsOf } from '../../common/unknown-values';
import { voiceChoices } from '../../common/voice-choices';
import { providerLabel, workChoice, type WorkChoice, type WorkCli } from '../../../shared/src/settings-work';
import type { Sink } from '../broadcast';
import type { IpcMainLike } from '../ipc/handler-types';
import { registerVoicePlan, type Thinkers } from '../ipc/voice-plan';
import type { LocalModel } from '../local-model/service';
import type { Confirmations } from '../manage/confirmations';
import { PlanProposals, type PlanView } from '../manage/plan-proposals';
import { Board, type BoardDeps } from '../reasoning/board';
import { CliQuestions, type CliQuestionDeps } from '../reasoning/cli-question';
import { Consent, type ConsentDeps } from '../reasoning/consent';
import { PlanActs } from '../reasoning/plan-acts';
import type { NamedProject } from '../reasoning/plan-request';
import { PlanWork } from '../reasoning/plan-work';
import { Thinker } from '../reasoning/thinker';
import type { SessionControl } from '../session-control';
import { allowLook } from '../show-where/question';
import { ShowWhere, type ShowWhereDeps } from '../show-where/show-where';
import type { VoiceSessions } from '../voice/voice-sessions';
import { sayable } from '../voice/words';
import type { AppCommands } from './app-commands';

/** What thinking needs of main.ts. */
export interface ReasoningDeps extends Omit<CliQuestionDeps, 'log'>, Pick<ConsentDeps, 'getSetting' | 'setSetting'> {
  isCliEnabled: (cli: WorkCli) => boolean;
}

export interface VoiceBoardDeps extends Pick<BoardDeps, 'heardBy' | 'mayCarryOut'> {
  reasoning: ReasoningDeps;
  sessions: VoiceSessions;
  model: Pick<LocalModel, 'answer' | 'forgetPictures'>;
  commands: Pick<AppCommands, 'run'>;
  live: Pick<SessionControl['shared']['live'], 'waitFor' | 'stateOf' | 'currentId'>;
  confirmations: () => Pick<Confirmations, 'request'>;
  listProjects: () => { id: string; name: string; status?: string }[];
  projectInFront: () => Promise<string | null>;
  /** How the conversation there is now lets the user say yes. */
  answers: () => Answers;
  /** The saved settings of the app. */
  getSettings: () => unknown;
  /** The log of what the voice did on the screen. */
  record: ShowWhereDeps['record'];
  send: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  log: { error(...args: unknown[]): void };
}

/** `chosen`: who thinks, as the user chose in the settings. `forgetPictures`: what the local model saw of the screen leaves the memory. */
export interface VoiceBoardOfApp {
  board: Board;
  work: PlanWork;
  where: ShowWhere;
  acts: PlanActs;
  thinkers: Thinkers;
  thinker: Thinker;
  chosen: () => WorkChoice;
  forgetPictures: () => void;
}

/** What a session tells of itself, after which its state may be another. */
const OF_SESSIONS = new Set(['session-detected', 'session-forked', 'cli-busy-state', 'cli-subagent-state', 'terminal-notification', 'process-exited']);
/** They come many at a time, and the state is known a moment after. */
const SOON_MS = 250;
/** Whoever thinks is told of these many projects, by a short name each. */
const MAX_PROJECTS = 60;

/** Whether nothing of it goes on until the user says so anew: it is over, was changed, or one of its steps failed. In a pause it only waits. */
const isAtRest = ({ state, steps }: PlanView): boolean => (state !== 'approved' && state !== 'paused') || steps.some((step) => step.state === 'failed');

/** The plans of the voice: who made them hears of each change, once there is somebody to tell. */
export function createPlans(): { plans: PlanProposals; followedBy: (board: VoiceBoardOfApp) => void } {
  let follower: VoiceBoardOfApp | null = null;
  const plans = new PlanProposals({
    changed: (plan) => {
      follower?.board.planChanged(plan);
      follower?.work.follow(plan);
      follower?.where.follow();
      if (isAtRest(plan)) follower?.forgetPictures();
    },
  });
  return {
    plans,
    followedBy: (board) => {
      follower = board;
    },
  };
}

/** The board is drawn again when the sessions of its plan may be at something else, and when who looks at the screen, or whether anyone may, is another. */
function followTheApp(board: Board, where: ShowWhere, addSink: VoiceBoardDeps['addSink']): void {
  let timer: NodeJS.Timeout | null = null;
  const tell = (): void => {
    timer = null;
    if (board.view()?.plan?.steps.some(({ sessions }) => sessions.some(({ sessionId }) => sessionId !== null))) board.tell();
  };
  addSink((channel) => {
    if (OF_SESSIONS.has(channel)) timer ??= setTimeout(tell, SOON_MS).unref();
    if (channel !== 'global-settings-changed') return;
    where.settingsChanged();
    if (board.view()) board.tell();
  });
}

/** The user's yes to a CLI that thinks, without which nothing goes out to it. */
function consentOf({ confirmations, answers, reasoning: { getSetting, setSetting }, send }: VoiceBoardDeps): Consent {
  return new Consent({
    confirmations,
    answers,
    getSetting,
    setSetting,
    changed: (allowed) => {
      send('voice-thinkers-changed', allowed);
    },
  });
}

interface BoardParts {
  thinker: Thinker;
  work: PlanWork;
  consent: Consent;
  chosen: () => WorkChoice;
  localModel: () => string;
}

/** Where a step the user does is on the screen: looked at only with their yes. */
function showWhereOf({ confirmations, getSettings, record, log }: VoiceBoardDeps, { thinker, work, consent, chosen }: BoardParts, changed: () => void): ShowWhere {
  return new ShowWhere({
    guided: () => work.guided(),
    who: chosen,
    thinker,
    record,
    changed,
    log,
    mayGoOut: (who, signal) => consent.mayGoOut({ ...who, label: providerLabel(who.provider) }, signal),
    allow: (asked, signal) => allowLook(confirmations(), asked, signal),
    isOn: () => fieldsOf(getSettings()).agentsSeeScreen === true,
    clock: { now: () => Date.now(), sleep: (ms, signal) => sleep(ms, undefined, { signal }) },
  });
}

/** What the window and the phones are shown of the plan and of what is thought about. */
function boardOf(plans: PlanProposals, deps: VoiceBoardDeps, { thinker, work, consent, chosen, localModel }: BoardParts, where: () => ShowWhere): Board {
  const {
    answers,
    heardBy,
    mayCarryOut,
    reasoning: { isCliEnabled },
    sessions,
    live,
    listProjects,
    projectInFront,
    send,
    log,
  } = deps;
  return new Board({
    thinker,
    plans,
    answers,
    heardBy,
    mayCarryOut,
    chosen,
    localModel,
    isCliEnabled,
    steps: {
      isYours: (plan, stepId) => work.isYours(plan, stepId),
      noteOf: (key) => work.noteOf(key),
      whyNoScreen: () => work.whyNoScreen(),
      whereOf: (stepId) => where().of(stepId),
      startedFor: (key) => sessions.startedFor(key).map(({ sessionId }) => ({ sessionId: live.currentId(sessionId) })),
      stateOf: (id) => live.stateOf(id),
    },
    mayGoOut: (by, signal) => consent.mayGoOut(by, signal),
    isLetOut: (by) => consent.isLetOut(by),
    projects: (): NamedProject[] =>
      listProjects()
        .filter(({ status }) => status !== 'done')
        .slice(0, MAX_PROJECTS)
        .map(({ id, name }, index) => ({ id, name: sayable(name), ref: `p${index + 1}` })),
    projectInFront,
    changed: (view) => {
      send('voice-board-changed', view);
    },
    now: () => Date.now(),
    log,
  });
}

export function createVoiceBoard(plans: PlanProposals, deps: VoiceBoardDeps): VoiceBoardOfApp {
  const { reasoning, sessions, model, commands, live, getSettings, addSink, log } = deps;
  const work = new PlanWork({
    plans,
    sessions,
    live,
    changed: () => {
      board.tell();
    },
    log,
  });
  const consent = consentOf(deps);
  const localModel = (): string => voiceChoices(getSettings()).model;
  const chosen = (): WorkChoice => {
    const choice = workChoice('workReasoning', fieldsOf(getSettings()));
    return choice.provider === 'local' ? { ...choice, model: localModel() } : choice;
  };
  const thinker = new Thinker({ local: model, cli: new CliQuestions({ ...reasoning, log }), resolve: sessions.resolve });
  const parts: BoardParts = { thinker, work, consent, chosen, localModel };
  const where: ShowWhere = showWhereOf(deps, parts, () => {
    board.tell();
  });
  const board = boardOf(plans, deps, parts, () => where);
  followTheApp(board, where, addSink);
  const disallow = (provider: string): void => {
    consent.takeBack(provider);
    work.disallowed(provider);
    where.disallowed(provider);
    // What it is asked now would go on, and be asked a second time.
    if (board.view()?.thinking?.by.provider === provider) board.cancel();
  };
  const openSession = async (sessionId: string): Promise<boolean> => (await commands.run({ kind: 'session', sessionId })).outcome === 'done';
  return {
    board,
    work,
    where,
    acts: new PlanActs({ board, work, where, plans, openSession }),
    thinkers: { allowed: () => consent.allowed(), disallow },
    thinker,
    chosen,
    forgetPictures: () => {
      void model.forgetPictures();
    },
  };
}

export function registerVoiceBoard(ipcMain: Pick<IpcMainLike, 'handle'>, plans: PlanProposals, { board, acts, where, thinkers }: VoiceBoardOfApp, isPageInFront: (page: WebContents) => boolean): void {
  registerVoicePlan(ipcMain, { board, acts, plans, where, thinkers, isPageInFront });
}
