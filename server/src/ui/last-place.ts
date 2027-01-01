// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting again where one left off, as the desktop reopens what one was in: the last place of the interface is kept, and
// the next start opens on it; with none, on the start page.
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

/** Where the program opens: where it was left, when that view is still offered and has what it is about. */
export function firstPlace(views: readonly ViewDefinition[], preferences: Preferences): Place {
  const kept = preferences.get(LAST);
  const view = views.find((one) => one.id === kept?.viewId);
  if (kept && view && fits(view.scope, kept.target)) return { viewId: kept.viewId, target: kept.target };
  return { viewId: views.some((one) => one.id === START) ? START : viewsFirst(views), target: {} };
}

/** Keeps each place the interface comes to; not a hidden view, as an editor, nor a form. */
export function keepLastPlace(host: NavigationHost, views: readonly ViewDefinition[], preferences: Preferences): () => void {
  return host.places.subscribe(() => {
    const { viewId, target } = host.places.get().top;
    const view = views.find((one) => one.id === viewId);
    if (view && !view.hidden && !FORMS.has(viewId)) preferences.set(LAST, { viewId, target: plainTarget(target) });
  });
}
