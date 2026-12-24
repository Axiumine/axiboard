// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may look at the screen, and with which yes of the user's: a session they
// started themselves, which asks on the computer for each app and for some
// minutes, and a step of a plan they approved, for the apps the step names.

import { starterIdOf } from '../../../shared/src/session-origin';
import { createAskUser, type Ask, type AskUser, type AskUserDeps } from '../manage/ask-user';
import { quoted } from '../manage/confirm-text';
import type { ApprovedStep, PlanProposals } from '../manage/plan-proposals';
import { LEAD } from '../manage/squad-link';
import { Refusal, refuse } from '../session-control-messages';
import { CLI_NAMES } from '../session-starts';
import type { ControlLiveState, SessionMeta } from '../session-control-types';
import { CONSENT_MINUTES, WHOLE_SCREEN, type Consents } from './consents';
import { isNamed } from './names';
import { DRAWN_SECONDS, type Looker, type Wanted } from './looks';

interface SessionLookersDeps extends Pick<AskUserDeps, 'app' | 'settingsFor'> {
  consents: Consents;
  /** The keys that end all of it, as the user reads them (stop-keys.ts). */
  stopKeys: string;
  db: Pick<AskUserDeps['db'], 'getCachedSessionInfo'> & { getMeta(id: string): SessionMeta | null | undefined };
  liveState: (id: string) => ControlLiveState | null | undefined;
}

const NOT_THEIRS = 'Only a session the user started may look at the screen: not one that a session, a scheduled task or an app started.';
const NOT_PLANNED = 'The plan the user approved does not say that this step looks at that, or the step is no longer being done.';

const TITLES: Record<Exclude<Wanted['kind'], 'app'>, string> = { screen: 'all that is on your screen', picked: 'what you share from your screen' };
const SEES: Record<Wanted['kind'], string> = {
  app: 'The window of this program, each time it asks. No other program, and none of Axiboard\'s windows.',
  screen: 'Every window on the display you are at, but not Axiboard\'s, each time it asks.',
  picked: 'What you choose in the dialog your system shows next. Axiboard cannot tell which program it is, or whether a password manager is on it.',
};

function questionOf(wanted: Wanted, cli: string, stopKeys: string): Ask {
  const what = wanted.kind === 'app' ? `${quoted(wanted.app)} on your screen` : TITLES[wanted.kind];
  return {
    tool: 'look_at_screen',
    title: `Look at ${what} for ${CONSENT_MINUTES} minutes`,
    where: 'computer',
    details: [
      { label: 'It sees', value: SEES[wanted.kind] },
      { label: 'It goes to', value: `The model of ${cli}, as what you paste in the session. It stays in the session's conversation, on this computer too.` },
      ...(wanted.kind === 'picked' ? [] : [{ label: 'It may draw', value: `Marks on the screen, to point at something. Clicks go through them, and they go after ${DRAWN_SECONDS} seconds.` }]),
      { label: 'To end it', value: `Press ${stopKeys}, or turn it off in Settings › Features.` },
    ],
  };
}

export class SessionLookers {
  private readonly deps: SessionLookersDeps;
  private readonly askUser: AskUser;

  constructor(deps: SessionLookersDeps) {
    this.deps = deps;
    this.askUser = createAskUser({ ...deps, refuse, runningSession: id => this.running(id) });
  }

  /** Whether the user started it: one of a squad that has a name of its own was started for that squad. */
  mayLook(sessionId: string): boolean {
    const meta = this.deps.db.getMeta(sessionId);
    return starterIdOf(meta?.launchedBy) === null && (meta?.squadName ?? LEAD) === LEAD && !meta?.scheduleId;
  }

  of(sessionId: string): Looker {
    if (!this.mayLook(sessionId)) refuse(NOT_THEIRS);
    const { db } = this.deps;
    const known = db.getCachedSessionInfo(sessionId);
    const name = db.getMeta(sessionId)?.name || known?.aiTitle || known?.summary || 'a session';
    return { id: sessionId, name, allow: (wanted, signal) => this.allow(sessionId, wanted, signal) };
  }

  private async allow(sessionId: string, wanted: Wanted, signal?: AbortSignal): Promise<void> {
    const { consents, stopKeys } = this.deps;
    const app = wanted.kind === 'app' ? wanted.app : WHOLE_SCREEN;
    if (consents.has(sessionId, app)) return;
    const cli = CLI_NAMES[this.running(sessionId)?.runtime ?? 'claude'];
    await this.askUser({ id: sessionId }, questionOf(wanted, cli, stopKeys), signal);
    consents.give(sessionId, app);
  }

  private running(id: string): ControlLiveState | null {
    const session = this.deps.liveState(id);
    return session && !session.exited && session.type === 'cli' ? session : null;
  }
}

/** A step the user approved, while it is being done. */
export function planLooker(plans: Pick<PlanProposals, 'mayUseApp'>, step: ApprovedStep): Looker {
  const mayLook = (wanted: Wanted): boolean => wanted.kind === 'app'
    && step.step.apps.some(app => isNamed(wanted.app, app) && plans.mayUseApp(step, app));
  return {
    id: `plan:${step.key}`,
    name: 'your plan',
    allow: wanted => (mayLook(wanted) ? Promise.resolve() : Promise.reject(new Refusal(NOT_PLANNED))),
  };
}
