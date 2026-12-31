// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The registry of the Node Knowledge tab's views (legacy: knViewRenderers, which
// each view file filled with `knViewRenderers.search = renderKnowledgeSearch`).
//
// A view beyond Overview and Settings (Search, Trace, Impact, Query, ADR, Coverage,
// Compare, Lens) is a React component registered here under its id of
// KnowledgeModel.VIEWS:
//
//   registerKnowledgeView('search', KnowledgeSearch);
//
// A view that is not registered is not offered in the bar, exactly as the legacy
// bar filtered KnowledgeModel.VIEWS by knViewRenderers. Register before the tab is
// drawn (installKnowledgeIsland() does, in island.ts).
//
// What a view gets (KnowledgeViewProps) is what a legacy renderer got:
//   renderKnowledgeX(project, view, folder, body)  ->  <X project folder body hostRef .../>
//
// - Its per-folder data is the same mutable object as before:
//     const d = knViewData(state, 'search', folder)   // state.ts, where KnViewTypes types it by the id
//   with the same `init` pattern as knSearchState/knImpactState (state.ts has those
//   three; the others come with their view). It lives in the tab's per-project state,
//   so it survives a redraw of the page, and knOnChanged drops it for 'adr', 'traces'
//   and 'deleted' changes (state.ts).
// - It draws again (legacy: calling renderKnowledgeX once more, after a load or a
//   click) with `redraw()`: mutate the data, then call it. It does nothing once the
//   view is gone (legacy: `if (view.isConnected)`), so an answer that comes after the
//   folder or view was switched is dropped, as before. React keeps the DOM it can
//   (focus and typed text stay) where the legacy view replaced it.
// - `redrawTab()` is renderKnowledgeTab(project, body): the whole tab afresh (the
//   view mounts again from the data), `statusChanged()` is knStatusChanged(project).
// - `hostRef` is the element of the legacy `view` argument (#kn-view): for code that
//   needs the element (isConnected checks, imperative DOM such as the Lens slot).
//   React attaches a parent's ref after its children's layout effects: read it in
//   useEffect, event handlers and promise callbacks, not while rendering and not in a
//   useLayoutEffect of the view (there it is still null).
//
// The component renders the content of #kn-view; the tab draws the element itself
// (and the gate pages, Overview and Settings, which are not views of the registry).
import type { ComponentType, RefObject } from 'react';
import type { KnProject, KnTabState } from './state';

export interface KnowledgeViewProps {
  /** The project the tab is drawn for (legacy `project`). */
  project: KnProject;
  /** The folder shown: knFolder(project, state), never empty here (the gate keeps the view back otherwise). */
  folder: string;
  /** The project page's body the tab is drawn in (legacy `body`, the last argument of a renderer). */
  body: HTMLElement;
  /** The tab's state of the project (legacy knState(project)). */
  state: KnTabState;
  /** The element the view is drawn in (legacy `view`, #kn-view). */
  hostRef: RefObject<HTMLDivElement | null>;
  /** Draw this view again from its data (legacy: renderKnowledgeX(project, view, folder, body)). */
  redraw: () => void;
  /** Draw the whole tab again (legacy: renderKnowledgeTab(project, body)). */
  redrawTab: () => void;
}

export type KnowledgeViewComponent = ComponentType<KnowledgeViewProps>;

const views = new Map<string, KnowledgeViewComponent>();

/** Add a view to the tab (legacy `knViewRenderers[id] = render`). */
export function registerKnowledgeView(id: string, component: KnowledgeViewComponent): void {
  views.set(id, component);
}

/** The component registered for a view id, if any (legacy `knViewRenderers[id]`). */
export function knowledgeViewComponent(id: string): KnowledgeViewComponent | undefined {
  return views.get(id);
}

/** True when the view is drawn by the app (Overview and Settings always are). */
export function knowledgeViewRegistered(id: string): boolean {
  return views.has(id);
}

/** The ids registered, in registration order. */
export function registeredKnowledgeViews(): string[] {
  return [...views.keys()];
}

/** Forget every registered view (tests). */
export function clearKnowledgeViews(): void {
  views.clear();
}
