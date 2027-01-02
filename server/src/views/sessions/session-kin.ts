// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who launched whom, as the desktop's menu of a session has it: the one it continues, the one that launched it, those it
// launched, and its squad's messages.
import type { Session } from '@axiboard/shared/remote/dto';
import { launcherOf } from '@axiboard/shared/session-launches';
import { sessionTitle } from '@axiboard/shared/session-rows';
import type { Handoffs } from '../../../../src/common/ipc/handoff-answers';
import { attempt } from '../attempt';
import { isRunning, type ListFacts } from './list-model';
import { openSession, type Deps } from './session-actions';

export interface Kin {
  /** The session it continues, the latest one still listed. */
  readonly previous: Session | undefined;
  readonly launcher: Session | null;
  readonly launched: readonly Session[];
  readonly running: (sessionId: string) => boolean;
}

interface Known {
  /** Every listed session by its id. */
  readonly launches: ReadonlyMap<string, Session>;
  readonly handoffs: Handoffs;
  readonly running: (sessionId: string) => boolean;
}

export function kinOf(session: Session, { launches, handoffs, running }: Known): Kin {
  const id = session.sessionId;
  return {
    previous: (handoffs[id]?.from ?? []).flatMap((from) => launches.get(from) ?? []).at(-1),
    launcher: launcherOf(session, launches),
    launched: [...launches.values()].filter((one) => launcherOf(one, launches)?.sessionId === id),
    running,
  };
}

/** What the menu of a session takes from what is known of the sessions, its kin too. */
export function knownOf(facts: ListFacts, session: Session, handoffs: Handoffs) {
  const id = session.sessionId;
  const running = (other: string): boolean => isRunning(facts, other);
  const kin = kinOf(session, { launches: facts.launches, handoffs, running });
  return { running: running(id), unread: facts.notices.ready.has(id), later: facts.later[id], laterOff: !!facts.laterOff, pulls: facts.pullRequests[id] ?? [], kin };
}

/** An item of the session's menu, as session-menu.ts has them. */
interface KinItem {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly run: () => unknown;
}

/** The squad's story, written now, in the file viewer beside the session. */
async function openSquadMessages(deps: Deps, { sessionId }: Session): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const answer = await deps.link.computer('get-squad-story', sessionId);
    if (answer.file) deps.navigation.open('files.session-file', { sessionId, focusOn: { filePath: answer.file, panel: '1' } });
    return answer;
  });
}

async function askLaunched(deps: Deps, { launched, running }: Kin): Promise<void> {
  const choices = launched.map((one) => ({ id: one.sessionId, title: sessionTitle(one), ...(one.squadName ? { detail: one.squadName } : {}) }));
  const picked = await deps.dialogs.pick({ title: 'Launched sessions', choices });
  for (const one of launched.filter((child) => child.sessionId === picked)) openSession(deps, one, running);
}

function otherItem(deps: Deps, kin: Kin, { id, title, other }: { id: string; title: string; other: Session }): KinItem {
  return { id, title, detail: sessionTitle(other), run: () => openSession(deps, other, kin.running) };
}

export function kinItems(deps: Deps, session: Session, kin: Kin | undefined): KinItem[] {
  if (!kin) return [];
  const { previous, launcher, launched } = kin;
  return [
    ...(previous ? [otherItem(deps, kin, { id: 'open-previous', title: 'Open previous session', other: previous })] : []),
    ...(launcher ? [otherItem(deps, kin, { id: 'open-launcher', title: 'Open launching session', other: launcher })] : []),
    ...(launched.length ? [{ id: 'open-launched', title: 'Launched sessions…', run: () => askLaunched(deps, kin) }] : []),
    // Only a session of a squad has a name in it. Those of an app outside Axiboard have no messages.
    ...(session.squadName && !session.launchedFrom ? [{ id: 'squad-messages', title: 'Squad messages', run: () => openSquadMessages(deps, session) }] : []),
  ];
}
