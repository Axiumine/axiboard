// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the rendered project list shows, kept by its container, and how a change of one row reaches the screen. Below
// renderProjectList (list-render.ts), which works the model out, and the rows and drawers, which change it.
import { present } from '../../../common/present';
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { RawColors } from '../../theme/react';
import { E } from './list-env';
import type { RowData } from './list-rows';
import { ProjectList } from './ProjectList';
import type { ListModel } from './ProjectList';

const models = new WeakMap<Element, ListModel>();

/** The model of the list in `container` (the list's container by default), if it was rendered. */
export function listModel(container: Element | null = E.projectsContent): ListModel | undefined {
  return container ? models.get(container) : undefined;
}

/** Renders `model` in `container` before returning. */
export function commitList(container: Element, model: ListModel): void {
  models.set(container, model);
  mountIsland(container, createElement(ProjectList, { model: { ...model } }), { sync: true });
}

/** Renders the model of the list again (after a change of its rows or drawers). */
export function commitListModel(): void {
  const container = E.projectsContent;
  const model = listModel(container);
  if (container && model) commitList(container, model);
}

let batchDepth = 0;
let batchDirty = false;

/** Runs `fn`, rendering the list once at the end for all the row updates it made (updateListRow). */
export function batchListUpdates<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (!batchDepth && batchDirty) {
      batchDirty = false;
      commitListModel();
    }
  }
}

/** Changes what one row of the rendered list shows; false when the list has no such row. */
export function updateListRow(projectId: string, change: (data: RowData) => Partial<RowData>): boolean {
  const model = listModel();
  const data = model?.rows.get(projectId);
  if (!model || !data) return false;
  model.rows.set(projectId, { ...data, ...change(data) });
  if (batchDepth) batchDirty = true;
  else commitListModel();
  return true;
}

/** The project id of `row` when it is a row of the rendered list (not one built on its own). */
export function liveRowId(row: Element | null | undefined): string | null {
  const container = E.projectsContent;
  const id = row?.getAttribute('data-project-id');
  if (!row || !id || !container || !container.contains(row) || row.id !== 'proj-' + id) return null;
  return listModel(container)?.rows.has(id) ? id : null;
}

/**
 * An element rendered on its own, outside the list (the builders other scripts call). With
 * `rawColors`, in the app's own colours: what AppTheme.paint() paints before it goes on the page.
 */
export function renderDetached(element: ReactElement, { rawColors = false }: { rawColors?: boolean } = {}): HTMLElement {
  const host = document.createElement('div');
  mountIsland(host, rawColors ? createElement(RawColors, null, element) : element, { sync: true });
  const node = present(host.querySelector<HTMLElement>(':scope > *'), 'rendered element');
  unmountIsland(host, { sync: true });
  return node;
}
