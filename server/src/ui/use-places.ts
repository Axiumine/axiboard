// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the interface is, its tabs, and how it goes elsewhere.
import { useRef } from 'react';
import { rekeyShows } from './agent-shows';
import type { ViewDefinition, ViewTarget } from './contract';
import type { AppHosts } from './app-types';
import { isDead } from './dead-sessions';
import { chatDraft, chatFiles } from './drafts';
import { renameSession, type NavigationHost, type Place } from './navigation';
import { layoutsIn } from './pane-layouts';
import { rekeyEditorTabs } from '../views/files/editor-tabs';
import { rekeyPrompt } from './prompt-box';
import { rekeyPages } from '../views/session-overview/memory';
import { rekeyOutput } from '../views/terminal/last-output';
import { fittingTabs, orderedTabs, useTabFacts } from '../views/projects/tabs';
import { rekeyLaunch } from '../views/terminal/launch-memory';
import { rekeyDoor } from './session-input';
import { useStore } from './store';
import { fits, plainTarget, scopeOf, tabsFor } from './tabs-model';
import { useEngineEvent, useShell } from './hooks';

export interface Places {
  readonly place: Place;
  /** What the view on screen gets: the place's target, completed with what the shell knows (complete-target.ts). */
  readonly target: ViewTarget;
  readonly view: ViewDefinition | undefined;
  readonly tabs: readonly ViewDefinition[];
  /** Opens a target on the view asked, else the last one used for its kind, else its first tab. */
  readonly open: (viewId: string | undefined, target: ViewTarget) => void;
  /** Another view of the same target, as a tab. */
  readonly go: (viewId: string) => void;
  readonly tab: (by: number) => void;
  readonly tabAt: (at: number) => void;
  readonly back: () => void;
}

const sameTarget = (a: ViewTarget, b: ViewTarget): boolean => a.projectId === b.projectId && a.folder === b.folder && a.sessionId === b.sessionId && a.focusOn === b.focusOn;

/** The same object while it says the same: a view may watch its target, and must not see a new one at every draw. */
function useKept(target: ViewTarget): ViewTarget {
  const kept = useRef(target);
  if (!sameTarget(kept.current, target)) kept.current = target;
  return kept.current;
}

/** The view to open a target on when none is asked. */
export function viewFor(views: readonly ViewDefinition[], target: ViewTarget, last: string | undefined): string {
  const tabs = orderedTabs(tabsFor(views, '', target));
  const remembered = tabs.find((view) => view.id === last && fits(view.scope, target));
  const own = tabs.find((view) => view.scope === scopeOf(target));
  return (remembered ?? own ?? tabs[0])?.id ?? '';
}

export function usePlaces(host: NavigationHost, views: readonly ViewDefinition[], complete: (target: ViewTarget) => ViewTarget): Places {
  const { link } = useShell();
  const { top: place } = useStore(host.places);
  const target = useKept(complete(place.target));
  const view = views.find((one) => one.id === place.viewId);
  const tabs = fittingTabs(orderedTabs(tabsFor(views, place.viewId, target)), useTabFacts(target.projectId), place.viewId);
  // The last view of each kind, and of each project by itself: a project opens on its Overview the first time.
  const last = useRef(new Map<string, string>());
  const lastKey = (scope: string, { projectId = '' }: ViewTarget): string => (scope === 'project' ? `project:${projectId}` : scope);
  // Only a view of what the target is: a project's tab opened from a session keeps the session in its target, and a
  // session chosen later must not lead back to that tab. A form or a note is no tab to come back to, and the terminal of
  // a dead session is no choice of the user's.
  if (view && !view.hidden && view.scope === scopeOf(target) && !isDead(link, target.sessionId ?? '')) last.current.set(lastKey(view.scope, target), view.id);
  const goTab = (id: string | undefined): void => {
    if (id) host.jump(id, plainTarget(target));
  };
  // One that died before it saved a message has nothing in its Chat: what it wrote last is on its terminal.
  const chosen = (asked: ViewTarget): string => (isDead(link, asked.sessionId ?? '') ? 'terminal.live' : viewFor(views, asked, last.current.get(lastKey(scopeOf(asked), asked))));
  return {
    place,
    target,
    go: goTab,
    view,
    tabs,
    open: (viewId, target) => host.jump(viewId ?? chosen(target), target),
    tab: (by) => goTab(tabs[(tabs.findIndex((one) => one.id === place.viewId) + by + tabs.length) % tabs.length]?.id),
    tabAt: (at) => goTab(tabs[at]?.id),
    back: () => host.navigation.close(),
  };
}

/**
 * A new session has a passing id until its program says its own, and a fork gives it another. What is kept under the old
 * id goes with it, whatever view is on screen: its places, its pane of a split, what an agent shows beside it, what it
 * was launched with, its card of the Session Overview and the message being written to it.
 */
export function useSessionRename({ navigation, preferences, drafts }: Pick<AppHosts, 'navigation' | 'preferences' | 'drafts'>): void {
  const { link } = useShell();
  useEngineEvent(({ event, args }) => {
    const [from, to] = args;
    if ((event !== 'session-detected' && event !== 'session-forked') || typeof from !== 'string' || typeof to !== 'string') return;
    navigation.places.set((was) => renameSession(was, from, to));
    layoutsIn(preferences).rekey(from, to);
    rekeyShows(link, from, to);
    rekeyPrompt(link, from, to);
    rekeyLaunch(preferences, from, to);
    rekeyPages(preferences, from, to);
    rekeyEditorTabs(preferences, from, to);
    rekeyOutput(link, from, to);
    rekeyDoor(link, from, to);
    drafts.move(chatDraft(from), chatDraft(to));
    drafts.move(chatFiles(from), chatFiles(to));
  });
}
