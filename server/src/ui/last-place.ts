// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting again where one left off, as the desktop reopens what one was in: the last place of the interface is kept, and
// the next start opens on it; with none, on the start page. A file in front in an editor is a place too, over its list.
import { isRecord } from '@axiboard/shared/is-record';
import type { ViewDefinition, ViewTarget } from './contract';
import type { NavigationHost, Place } from './navigation';
import { preference, type Preferences } from './preferences';
import { fits, plainTarget, viewsFirst } from './tabs-model';

interface Kept {
  readonly viewId: string;
  readonly target: ViewTarget;
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

function readPlace(stored: unknown): Kept | undefined {
  if (!isRecord(stored) || !isRecord(stored['target'])) return undefined;
  const viewId = text(stored['viewId']);
  if (!viewId) return undefined;
  const projectId = text(stored['target']['projectId']);
  const folder = text(stored['target']['folder']);
  const sessionId = text(stored['target']['sessionId']);
  return { viewId, target: { ...(projectId ? { projectId } : {}), ...(folder ? { folder } : {}), ...(sessionId ? { sessionId } : {}) } };
}

const LAST = preference<Kept | null>('shell.place', null, readPlace);

/** Forms, which are not a place to come back to. */
const FORMS: ReadonlySet<string> = new Set(['sessions.new', 'sessions.squad', 'sessions.handoff', 'agents.ask', 'projects.new']);

const START = 'sessions.start';

/** The editors, which are hidden views, each with the list of files it is opened over. */
const UNDER: ReadonlyMap<string, string> = new Map([
  ['files.editor', 'files.tree'],
  ['files.listed-editor', 'files.listed'],
  ['files.session-file', 'files.session'],
]);

/** Where the program opens: where it was left, when that view is still offered and has what it is about. */
export function firstPlace(views: readonly ViewDefinition[], preferences: Preferences): Place {
  const kept = preferences.get(LAST);
  const view = views.find((one) => one.id === kept?.viewId);
  if (kept && view && fits(view.scope, kept.target)) return { viewId: kept.viewId, target: kept.target };
  return { viewId: views.some((one) => one.id === START) ? START : viewsFirst(views), target: {} };
}

/** What is under a place that was left, so that escape leads somewhere from it; null for one that needs nothing. */
export function placeUnder(views: readonly ViewDefinition[], { viewId, target }: Place): Place | null {
  const view = views.find((one) => one.id === UNDER.get(viewId));
  return view ? { viewId: view.id, target } : null;
}

/** Keeps each place the interface comes to; not a form, nor a hidden view but an editor. */
export function keepLastPlace(host: NavigationHost, views: readonly ViewDefinition[], preferences: Preferences): () => void {
  return host.places.subscribe(() => {
    const { viewId, target } = host.places.get().top;
    const view = views.find((one) => one.id === viewId);
    if (view && (!view.hidden || UNDER.has(viewId)) && !FORMS.has(viewId)) preferences.set(LAST, { viewId, target: plainTarget(target) });
  });
}
