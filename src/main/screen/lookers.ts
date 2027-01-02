// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may look at the screen, and with which yes of the user's: a session they
// started themselves, which asks on the computer for each app and for some
// minutes: a device says who it is with what any program of the user can write
// (remote-auth.ts), so a phone answers only with a yes that it signs (signed-yes.ts).
// Where the system then has a question of its own, this one says the code that one
// will show (unlock.ts): it is asked again each time the system is.

import { starterIdOf } from '../../../shared/src/session-origin';
import { createAskUser, type Ask, type AskUser, type AskUserDeps } from '../manage/ask-user';
import { quoted } from '../manage/confirm-text';
import { LEAD } from '../manage/squad-link';
import { CANCELLED, refuse } from '../session-control-messages';
import { CLI_NAMES } from '../session-starts';
import type { ControlLiveState, SessionMeta } from '../session-control-types';
import { WHOLE_SCREEN, type Consents, type Follower } from './consents';
import type { Wanted } from './eyes';
import type { Asking, Looker } from './gate';
import { DRAWN_SECONDS } from './marking';
import type { Wish } from './signed-for';
import { macAsks } from './unlock';

interface SessionLookersDeps extends Pick<AskUserDeps, 'app' | 'settingsFor'> {
  consents: Consents;
  /** The keys that end all of it, as the user reads them; null when they do nothing here (stop-keys.ts). */
  stopKeys: () => string | null;
  /** How long a yes lasts here. */
  minutes: () => Promise<number>;
  /** Whether a phone may sign a yes here. */
  canSign: () => Promise<boolean>;
  db: Pick<AskUserDeps['db'], 'getCachedSessionInfo'> & { getMeta(id: string): SessionMeta | null | undefined };
  liveState: (id: string) => ControlLiveState | null | undefined;
}

const NOT_THEIRS = 'Only a session the user started may look at the screen: not one that a session, a scheduled task or an app started.';

const RESTS = 'The user said no a moment ago, so they are not asked again for a few minutes.';

const TITLES: Record<Exclude<Wanted['kind'], 'app'>, string> = { screen: 'all that is on your screen', picked: 'what you share from your screen' };
const SEES: Record<Wanted['kind'], string> = {
  app: "The window of this program, each time it asks. No other program, and none of Axiboard's windows.",
  screen: "Every window on the display you are at, but not Axiboard's, each time it asks: also notifications, and whatever another program shows meanwhile. A password manager that is only the small window of a browser's extension is not known.",
  picked: 'What you choose in the dialog your system shows next. Axiboard cannot tell which program it is, or whether a password manager is on it.',
};

interface About {
  cli: string;
  stopKeys: string | null;
  minutes: number;
  code: string | null;
  canSign: boolean;
}

/** What a phone signs for to let it. What the user picks at the computer is not such a thing. */
function wishFor(wanted: Wanted, { minutes, canSign }: About): Wish | null {
  if (!canSign || wanted.kind === 'picked') return null;
  return { app: wanted.kind === 'app' ? wanted.app : null, hands: false, minutes };
}

function questionOf(wanted: Wanted, about: About): Ask {
  const { cli, stopKeys, minutes, code } = about;
  const wish = wishFor(wanted, about);
  const what = wanted.kind === 'app' ? `${quoted(wanted.app)} on your screen` : TITLES[wanted.kind];
  return {
    tool: 'look_at_screen',
    title: `Look at ${what} for ${minutes} minutes`,
    where: 'computer',
    ...(wish ? { wish } : {}),
    details: [
      ...(code === null ? [] : [{ label: 'Then your Mac asks', value: macAsks(code), here: true as const }]),
      { label: 'It sees', value: SEES[wanted.kind] },
      { label: 'It goes to', value: `The model of ${cli}, as what you paste in the session. It stays in the session's conversation, on this computer too. The session can tell the others of its squad what it saw.` },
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
      ...deps,
      refuse,
      runningSession: (id) => this.running(id),
      answered: (id, outcome) => {
        if (outcome === 'no') deps.consents.refuse(id);
      },
    });
  }

  /** Whether the user started it: one of a squad that has a name of its own was started for that squad. */
  mayLook(sessionId: string): boolean {
    const meta = this.deps.db.getMeta(sessionId);
    return starterIdOf(meta?.launchedBy) === null && (meta?.squadName ?? LEAD) === LEAD && !meta?.scheduleId;
  }

  /** Does this for a session that may look. All it does is on the id that the session has at that moment. */
  async during<T>(sessionId: string, todo: (looker: Looker) => Promise<T>): Promise<T> {
    if (!this.mayLook(sessionId)) refuse(NOT_THEIRS);
    return this.deps.consents.during(sessionId, (who) => todo(this.lookerFor(who)));
  }

  private lookerFor(who: Follower): Looker {
    const { db, consents } = this.deps;
    const known = db.getCachedSessionInfo(who.id);
    const name = db.getMeta(who.id)?.name || known?.aiTitle || known?.summary || null;
    return {
      get id() {
        return who.id;
      },
      name,
      allow: (wanted, asking) => this.allow(who, wanted, asking),
      mayStill: (wanted) => consents.has(who.id, nameOf(wanted)),
      takeBack: (wanted) => {
        consents.takeBack(who.id, nameOf(wanted));
      },
    };
  }

  private async allow(who: Follower, wanted: Wanted, asking: Asking): Promise<void> {
    const { consents } = this.deps;
    if (asking.code === null && consents.has(who.id, nameOf(wanted))) return;
    if (consents.rests(who.id)) refuse(RESTS);
    await consents.whileAsking(who, () => this.ask(who, wanted, asking));
  }

  private async ask(who: Follower, wanted: Wanted, { signal, code }: Asking): Promise<void> {
    const { consents, stopKeys } = this.deps;
    const minutes = await this.deps.minutes();
    const cli = CLI_NAMES[this.running(who.id)?.runtime ?? 'claude'];
    // As who it is, not as who it was: its id is read again once the user has answered.
    await this.askUser(who, questionOf(wanted, { cli, stopKeys: stopKeys(), minutes, code, canSign: await this.deps.canSign() }), signal);
    // A stop came with the yes: it ended every yes, this one too.
    if (signal.aborted) refuse(CANCELLED);
    consents.give(who.id, nameOf(wanted), minutes);
  }

  private running(id: string): ControlLiveState | null {
    const session = this.deps.liveState(id);
    return session && !session.exited && session.type === 'cli' ? session : null;
  }
}
