// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions the voice opens: one with a task after a yes to all of it, an
// empty one at once, and those of a step of an approved plan. They are the
// user's own, started by voice (origin 'voice'), with the settings of their
// folder and the CLI, the model and the effort the user chose in Settings.
// What the user read must still be so when it starts, or nothing does.

import { agentStart, isWiderThanFolder } from '../external/agent-start';
import { startableAgent } from '../external/offered-agents';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import type { ControlDeps } from '../main-types';
import { askedStart, CHANGED, detailsOf, sealOf, titleOf, type AskedStart } from '../manage/asked-start';
import type { PlannedSession, ResolveSession, SessionToStart } from '../manage/plan-content';
import type { ApprovedStep, PlanProposals } from '../manage/plan-proposals';
import { Refusal, refuse } from '../session-control-messages';
import type { SessionControl } from '../session-control';
import { projectNamed } from '../session-control-read';
import { startingPrompt } from '../session-control-worktree';
import { checkedPrompt } from '../session-starts';
import { withStartChoice } from '../start-choice';
import type { VoiceChanges } from './voice-changes';

/** What starts a session, for the user (remote-launch.ts). */
export interface VoiceLauncher {
  launch(spec: Record<string, unknown>, trusted: { origin: 'voice' }): Promise<{ error?: string; sessionId?: string }>;
}

export interface VoiceSessionsDeps {
  host: Pick<ControlDeps, 'projects' | 'settingsFor' | 'isCliEnabled'>;
  core: Pick<SessionControl['shared'], 'inTurn' | 'live'>;
  launcher: VoiceLauncher;
  changes: Pick<VoiceChanges, 'sessionStarted'>;
  plans: Pick<PlanProposals, 'check'>;
}

const NOT_STARTED = 'The session did not start.';
/** What the user is told is why; the model is not, as these are the words of a program. */
export class NotStarted extends Refusal {
  readonly why: string;

  constructor(why: string) {
    super(NOT_STARTED);
    this.why = why;
  }
}

export interface Started {
  sessionId: string;
  projectId: string;
}

const DEFAULT_CLI = 'claude';
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a sentence, not a user's name
const BY_THE_USER = 'The user does the steps of this plan, and the app only shows them: nothing was started.';

export class VoiceSessions {
  readonly #deps: VoiceSessionsDeps;
  /** The sessions of each approved step that started, by its key: one that is begun again, after a failure or a change of the plan's other steps, goes on from there. */
  readonly #ofStep = new Map<string, Started[]>();

  constructor(deps: VoiceSessionsDeps) {
    this.#deps = deps;
  }

  /** One with a task: what the user is to read, and its start, to be called on their yes only. */
  withTask(asked: SessionAsked & { prompt: string }) {
    const prompt = checkedPrompt(asked.prompt);
    const { shown, details, seal } = this.#startOf(asked);
    return { title: titleOf(shown), projectId: shown.project.id, details: details(prompt), start: () => this.#startSealed({ ...asked, prompt, seal }) };
  }

  /** An empty one. With the Worktree setting of its folder on, the start also makes a branch; `widens`: of an agent whose permissions are not the folder's. */
  empty(asked: SessionAsked) {
    const { shown, details, seal, widens } = this.#startOf(asked);
    const makesWorktree = shown.options.worktree === true;
    // The last line is the prompt, which it has none of.
    return {
      title: `${titleOf(shown)}${makesWorktree ? ' in a new worktree' : ''}`,
      projectId: shown.project.id,
      details: details('').slice(0, -1),
      makesWorktree,
      ...(widens && { widens }),
      start: () => this.#startSealed({ ...asked, seal }),
    };
  }

  /** For a plan: where its session would run and with what. */
  readonly resolve: ResolveSession = (asked) => {
    const { shown, details, seal } = this.#startOf(asked);
    return { project: shown.project.id, details: details(checkedPrompt(asked.prompt)), seal };
  };

  /** One that was closed does no more work: the step, begun again, starts another in its place. */
  #isOver({ sessionId }: Started): boolean {
    const { live } = this.#deps.core;
    const state = live.stateOf(live.currentId(sessionId));
    return state === 'closed' || state === 'exited';
  }

  /** Starts the sessions of a step the user approved, one after the other, as they were approved. Where the user does the steps, it starts none. */
  startThoseOf(step: ApprovedStep): Promise<readonly Started[]> {
    return this.#deps.core.inTurn(async () => {
      if (step.mode !== 'do-it') refuse(BY_THE_USER);
      const started = this.#ofStep.get(step.key) ?? [];
      this.#ofStep.set(step.key, started);
      for (const [index, session] of step.step.sessions.entries()) {
        const was = started.at(index);
        if (was && !this.#isOver(was)) continue;
        this.#deps.plans.check(step);
        started[index] = await this.#launch(session);
      }
      return started;
    });
  }

  /** Those of a step that started, by the step's key (PlanView.steps). */
  startedFor(key: string): readonly Started[] {
    return this.#ofStep.get(key) ?? [];
  }

  #startOf(asked: SessionAsked): Planned {
    const { host } = this.#deps;
    const { project: given, cli, model, effort, agent } = asked;
    const profile = agent === undefined ? null : (startableAgent(agent) ?? refuse('That agent cannot be used any more.'));
    const project = projectNamed(host.projects.listProjects(), given) ?? refuse(`No project named "${given}".`);
    const named = { ...(cli && { cli }), ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) };
    // An agent runs on its CLI, with its own model: the user's choice for work in Settings is not put over it.
    const choose: Parameters<typeof askedStart>[1]['choose'] = (settings) => (profile ? { cli: cli ?? profile.cli, settings } : withStartChoice(named, DEFAULT_CLI, settings, host.isCliEnabled));
    const start = askedStart(host, { project, model, effort, choose });
    if (!profile) return { shown: start, options: start.options, details: (prompt) => detailsOf(start, prompt), seal: sealOf(start), widens: false };
    const ofAgent = agentStart(start, profile, { model, effort });
    return { ...ofAgent, widens: isWiderThanFolder(start, ofAgent) };
  }

  /** The starts run one at a time, for the whole app (session-starts.ts). */
  #startSealed(asked: Sealed): Promise<Started> {
    return this.#deps.core.inTurn(() => this.#launch(asked));
  }

  async #launch(asked: Sealed): Promise<Started> {
    const { changes, core, launcher } = this.#deps;
    const start = this.#startOf(asked);
    if (start.seal !== asked.seal) refuse(CHANGED);
    const {
      shown: { project, folder, cli },
      options,
    } = start;
    const launched = await launcher.launch(
      {
        mode: 'new',
        projectPath: folder,
        projectId: project.id,
        trackId: null,
        runtime: cli,
        options,
        ...(asked.prompt !== undefined && { initialPrompt: startingPrompt(asked.prompt) }),
      },
      { origin: 'voice' },
    );
    if (!launched.sessionId) throw new NotStarted(launched.error ?? '');
    const sessionId = core.live.noteStarted(launched.sessionId);
    changes.sessionStarted(sessionId, project.id);
    return { sessionId, projectId: project.id };
  }
}

/** A session that is asked for; `agent`: the id of the agent it is of. Without a prompt, an empty one. */
type SessionAsked = Omit<SessionToStart, 'prompt'> & { agent?: string; prompt?: string };

interface Planned {
  /** With the options the session will have, which the user reads. */
  shown: AskedStart;
  /** What the launch is given. */
  options: Record<string, unknown>;
  details: (prompt: string) => ConfirmationDetail[];
  seal: string;
  widens: boolean;
}

/** What was approved, and what is left of it to check. */
type Sealed = Pick<PlannedSession, 'seal'> & SessionAsked;
