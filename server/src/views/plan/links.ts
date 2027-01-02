// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who started or ticked an entry of the plan: how many sessions a row names, and the list that opens them.
import { isList } from '@axiboard/shared/is-record';
import type { ProjectPlan, Session } from '@axiboard/shared/remote/dto';
import { useContext } from 'react';
import { useLoaded, useShell } from '../../ui/hooks';
import { PreferencesContext } from '../../ui/preferences';
import { attempt } from '../attempt';
import { pickLinked, type Linked } from '../forges/linked';
import { openSession } from '../sessions/session-actions';
import { textOf, type PlanPart, type PlanRow } from './model';

/** The sessions of an entry that are still known, the latest first, each once. */
export function linkedSessions(links: ProjectPlan['links'], part: PlanPart, text: string, sessions: ReadonlyMap<string, Session>): Linked[] {
  const mine = (links ?? []).filter((link) => link.file === part && link.itemText === text).toReversed();
  const found = new Map<string, Linked>();
  for (const { sessionId, kind, at } of mine) {
    const session = sessions.get(sessionId);
    if (session && !found.has(sessionId)) found.set(sessionId, { session, kind, at });
  }
  return [...found.values()];
}

interface PlanSessions {
  readonly known: ReadonlyMap<string, Session>;
  readonly linkedTo: (row: PlanRow) => Linked[];
  /** One session opens at once, several are listed. */
  readonly open: (row: PlanRow) => void;
}

/** `wanted`: something on screen names a session, so the lists are read, the archived ones too. */
export function usePlanSessions(data: ProjectPlan | undefined, part: PlanPart, wanted: boolean): PlanSessions {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const needed = wanted || Boolean(data?.links?.length);
  const folders = useLoaded(`plan-sessions:${needed}`, (engine) => (needed ? engine.request('get-projects', true) : Promise.resolve([])), ['projects-changed', 'session-detected', 'session-forked']);
  const known = new Map((folders.data ?? []).flatMap((folder) => folder.sessions).map((session) => [session.sessionId, session]));
  const linkedTo = (row: PlanRow): Linked[] => linkedSessions(data?.links, part, textOf(row), known);
  const pick = async (linked: readonly Linked[]): Promise<void> => {
    const found = linked.length === 1 ? linked[0] : await pickLinked(dialogs, linked);
    if (!found) return;
    const active = await link.request('get-active-sessions');
    openSession({ link, dialogs, navigation, preferences, reload: folders.reload }, found.session, (id) => isList(active) && active.includes(id));
  };
  return { known, linkedTo, open: (row) => void attempt(dialogs, () => pick(linkedTo(row))) };
}
