// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions that worked on an issue or a merge request, as the desktop's "2 sessions" badge: the project's links from
// its items, those whose session is still known, the newest first; one opens at once, several are chosen from.
import { isList } from '@axiboard/shared/is-record';
import type { Session } from '@axiboard/shared/remote/dto';
import { liveFromStates, sessionTitle } from '@axiboard/shared/session-rows';
import { useContext } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { isRunning } from '../sessions/list-model';
import { openSession } from '../sessions/session-actions';
import type { StartItem } from './start-session';
import { plural, when } from './text';

export interface Linked {
  readonly session: Session;
  /** 'started' or, for any other, ticked. */
  readonly kind: string;
  readonly at: string;
}

/** Asks which of the sessions that worked on something; undefined when left. */
export async function pickLinked(dialogs: Dialogs, linked: readonly Linked[]): Promise<Linked | undefined> {
  const choices = linked.map(({ session, kind, at }) => ({ id: session.sessionId, title: plainText(sessionTitle(session)), detail: `${kind === 'started' ? 'started' : 'ticked'} · ${when(at)}` }));
  const picked = await dialogs.pick({ title: 'Sessions that worked on this', choices });
  return linked.find(({ session }) => session.sessionId === picked);
}

export interface LinkedSessions {
  /** "2 sessions", or '' when no known session worked on the item. */
  readonly badge: (item: Pick<StartItem, 'kind' | 'itemText'> | null) => string;
  /** Opens the one that did, or asks which; says when none did. */
  readonly open: (item: Pick<StartItem, 'kind' | 'itemText'> | null) => Promise<void>;
}

function useLinks(projectId: string) {
  const plan = useLoaded(`plan-links ${projectId}`, async (link) => (link.has('get-project-plan') ? (accepted(await link.request('get-project-plan', projectId)).links ?? []) : []), ['project-plan-changed']);
  const links = plan.data ?? [];
  const wanted = links.length > 0;
  // The sessions are read only where something is linked to one.
  const known = useLoaded(`linked-sessions ${projectId} ${wanted}`, async (link) => (wanted ? (await link.request('get-projects', true)).flatMap((folder) => folder.sessions) : []), ['projects-changed', 'session-detected', 'session-forked']);
  return { links, sessions: new Map((known.data ?? []).map((session) => [session.sessionId, session])) };
}

export function useLinked(projectId: string): LinkedSessions {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const { links, sessions } = useLinks(projectId);
  const of = (item: Pick<StartItem, 'kind' | 'itemText'> | null): Linked[] => {
    // A session is there once, with the last thing it did.
    const seen = new Set<string>();
    return links
      .filter((one) => one.file === item?.kind && one.itemText === item.itemText)
      .toReversed()
      .flatMap((one) => {
        const session = sessions.get(one.sessionId);
        if (!session || seen.has(one.sessionId)) return [];
        seen.add(one.sessionId);
        return [{ session, kind: one.kind, at: one.at }];
      });
  };
  const show = async (session: Session): Promise<void> => {
    await attempt(dialogs, async () => {
      const states = await link.request('get-session-states');
      const live = liveFromStates(isList(states) ? states : [], {});
      openSession({ link, dialogs, navigation, preferences, reload: () => undefined }, session, (id) => isRunning({ live }, id));
    });
  };
  const open = async (item: Pick<StartItem, 'kind' | 'itemText'> | null): Promise<void> => {
    const found = of(item);
    const [only] = found;
    if (!only) {
      dialogs.notice('No session has worked on this yet.');
      return;
    }
    if (found.length === 1) {
      await show(only.session);
      return;
    }
    const picked = await pickLinked(dialogs, found);
    if (picked) await show(picked.session);
  };
  const badge = (item: Pick<StartItem, 'kind' | 'itemText'> | null): string => {
    const { length } = of(item);
    return length ? plural(length, 'session') : '';
  };
  return { badge, open };
}
