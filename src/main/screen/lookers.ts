// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may look at the screen, and with which yes of the user's: a session they
// started themselves, which asks on the computer for each app and for some
// minutes. Where the system then has a question of its own, this one says the
// code that one will show (unlock.ts): it is asked again each time the system is.

import { starterIdOf } from '../../../shared/src/session-origin';
import { createAskUser, type Ask, type AskUser, type AskUserDeps } from '../manage/ask-user';
import { quoted } from '../manage/confirm-text';
import { LEAD } from '../manage/squad-link';
import { CANCELLED, refuse } from '../session-control-messages';
import { CLI_NAMES } from '../session-starts';
import type { ControlLiveState, SessionMeta } from '../session-control-types';
import { WHOLE_SCREEN, type Consents } from './consents';
import type { Wanted } from './eyes';
import type { Asking, Looker } from './gate';
import { DRAWN_SECONDS } from './marking';

interface SessionLookersDeps extends Pick<AskUserDeps, 'app' | 'settingsFor'> {
  consents: Consents;
  /** The keys that end all of it, as the user reads them; null when they do nothing here (stop-keys.ts). */
  stopKeys: () => string | null;
  /** How long a yes lasts here. */
  minutes: () => Promise<number>;
  db: Pick<AskUserDeps['db'], 'getCachedSessionInfo'> & { getMeta(id: string): SessionMeta | null | undefined };
  liveState: (id: string) => ControlLiveState | null | undefined;
}

const NOT_THEIRS = 'Only a session the user started may look at the screen: not one that a session, a scheduled task or an app started.';

const RESTS = 'The user said no a moment ago, so they are not asked again for a few minutes.';

const TITLES: Record<Exclude<Wanted['kind'], 'app'>, string> = { screen: 'all that is on your screen', picked: 'what you share from your screen' };
const SEES: Record<Wanted['kind'], string> = {
  app: 'The window of this program, each time it asks. No other program, and none of Axiboard\'s windows.',
  screen: 'Every window on the display you are at, but not Axiboard\'s, each time it asks: also notifications, and whatever another program shows meanwhile. A password manager that is only the small window of a browser\'s extension is not known.',
  picked: 'What you choose in the dialog your system shows next. Axiboard cannot tell which program it is, or whether a password manager is on it.',
};

interface About { cli: string; stopKeys: string | null; minutes: number; code: string | null }

function questionOf(wanted: Wanted, { cli, stopKeys, minutes, code }: About): Ask {
  const what = wanted.kind === 'app' ? `${quoted(wanted.app)} on your screen` : TITLES[wanted.kind];
  return {
    tool: 'look_at_screen',
    title: `Look at ${what} for ${minutes} minutes`,
    where: 'computer',
    details: [
      ...(code === null ? [] : [{ label: 'Then your Mac asks', value: `For Touch ID or your password, with the code ${code}. If it shows another code, or none, cancel it: it is not Axiboard that asks.` }]),
      { label: 'It sees', value: SEES[wanted.kind] },
      { label: 'It goes to', value: `The model of ${cli}, as what you paste in the session. It stays in the session's conversation, on this computer too.` },
      ...(wanted.kind === 'picked' ? [] : [{ label: 'It may draw', value: `Marks on the screen, to point at something. Clicks go through them, and they go after ${DRAWN_SECONDS} seconds.` }]),
      { label: 'To end it', value: stopKeys ? `Press ${stopKeys}, or turn it off in Settings › Features.` : 'Turn it off in Settings › Features.' },
    ],
  };
}

const nameOf = (wanted: Wanted): string => (wanted.kind === 'app' ? wanted.app : WHOLE_SCREEN);

export class SessionLookers {
  private readonly deps: SessionLookersDeps;
  private readonly askUser: AskUser;

  constructor(deps: SessionLookersDeps) {
    this.deps = deps;
    this.askUser = createAskUser({
      ...deps, refuse, runningSession: id => this.running(id), answered: (id, outcome) => { if (outcome === 'no') deps.consents.refuse(id); },
    });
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
    const name = db.getMeta(sessionId)?.name || known?.aiTitle || known?.summary || null;
    const { consents } = this.deps;
    return {
      id: sessionId, name, allow: (wanted, asking) => this.allow(sessionId, wanted, asking),
      mayStill: wanted => consents.has(sessionId, nameOf(wanted)), takeBack: (wanted) => { consents.takeBack(sessionId, nameOf(wanted)); },
    };
  }

  private async allow(sessionId: string, wanted: Wanted, asking: Asking): Promise<void> {
    const { consents } = this.deps;
    if (asking.code === null && consents.has(sessionId, nameOf(wanted))) return;
    if (consents.rests(sessionId)) refuse(RESTS);
    await consents.whileAsking(sessionId, idNow => this.ask(sessionId, wanted, { ...asking, idNow }));
  }

  private async ask(sessionId: string, wanted: Wanted, { signal, code, idNow }: Asking & { idNow: () => string }): Promise<void> {
    const { consents, stopKeys } = this.deps;
    const minutes = await this.deps.minutes();
    const cli = CLI_NAMES[this.running(sessionId)?.runtime ?? 'claude'];
    await this.askUser({ id: sessionId }, questionOf(wanted, { cli, stopKeys: stopKeys(), minutes, code }), signal);
    // A stop came with the yes: it ended every yes, this one too.
    if (signal.aborted) refuse(CANCELLED);
    consents.give(idNow(), nameOf(wanted), minutes);
  }

  private running(id: string): ControlLiveState | null {
    const session = this.deps.liveState(id);
    return session && !session.exited && session.type === 'cli' ? session : null;
  }
}
