// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which views the main area offers for where it is: the tabs.
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { REMOTE_METHODS } from '@axiboard/shared/remote/method-names';
import type { ViewDefinition, ViewScope, ViewTarget } from './contract';

const METHODS: ReadonlySet<string> = new Set(REMOTE_METHODS);
const isMethod = (name: string): name is RemoteMethod => METHODS.has(name);

/** A view an engine does not give what it needs is not offered. */
export const offeredViews = (views: readonly ViewDefinition[], has: (method: RemoteMethod) => boolean): ViewDefinition[] => views.filter(({ needs }) => !needs || (isMethod(needs) && has(needs)));

/** A view's title where the interface is. */
export const titleAt = (view: ViewDefinition, target: ViewTarget): string => view.titleAt?.(target) ?? view.title;

/** What the interface opens on: the first view about the whole of Axiboard. */
export const viewsFirst = (views: readonly ViewDefinition[]): string => views.find((view) => view.scope === 'app' && !view.hidden)?.id ?? '';

/** Whether a view of a scope can be about a target: a session view needs a session, a project view a project. */
export function fits(scope: ViewScope, target: ViewTarget): boolean {
  if (scope === 'session') return !!target.sessionId;
  return scope === 'app' || !!target.projectId;
}

/** The views of where the interface is: a session has its own and its project's, a project its own, else Axiboard's. */
function viewsOf(views: readonly ViewDefinition[], scope: ViewScope | undefined, target: ViewTarget): ViewDefinition[] {
  if (scope === 'app' || (!target.sessionId && !target.projectId)) return views.filter((view) => view.scope === 'app');
  if (target.sessionId) return views.filter((view) => view.scope === 'session' || (view.scope === 'project' && !!target.projectId));
  return views.filter((view) => view.scope === 'project');
}

/** The tabs: those views, without the hidden ones but the one on screen. */
export function tabsFor(views: readonly ViewDefinition[], viewId: string, target: ViewTarget): ViewDefinition[] {
  const scope = views.find((view) => view.id === viewId)?.scope;
  return viewsOf(views, scope, target).filter((view) => !view.hidden || view.id === viewId);
}

/** What a tab gets: the same target, without what another view asked this one to show first. */
export function plainTarget({ projectId, folder, sessionId }: ViewTarget): ViewTarget {
  return { ...(projectId ? { projectId } : {}), ...(folder ? { folder } : {}), ...(sessionId ? { sessionId } : {}) };
}

export function scopeOf(target: ViewTarget): ViewScope {
  if (target.sessionId) return 'session';
  return target.projectId ? 'project' : 'app';
}
