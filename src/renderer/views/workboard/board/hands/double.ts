// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// double.ts — a double click or tap: writes in what is there, opens a widget, enters a group, or writes a new note.
import { unitOf } from '../../../../../../shared/src/workboard/members';
import type { BoardElement, Point } from '../../../../../../shared/src/workboard/types';
import { readWidget } from '../../../../../../shared/src/workboard/widgets/registry';
import type { Kit } from '../kit';
import { select, tell } from '../session/select';
import { canWrite, startWriting } from '../session/writing';
import { place } from './create';
import { hitTest } from './hit';

export function openWidget(kit: Kit, element: BoardElement): void {
  if (element.kind !== 'widget') return;
  const known = readWidget(element.props);
  const path = known?.data['path'];
  const root = known?.data['root'];
  if (typeof path !== 'string') tell(kit, 'There is nothing to open.');
  else kit.host.open(kit.projectId, { path, ...(typeof root === 'string' && { root }) });
}

/** Writes in an element or opens it: what Enter does too. */
export function act(kit: Kit, element: BoardElement): void {
  if (element.kind === 'widget') openWidget(kit, element);
  else if (canWrite(element)) startWriting(kit, element.id);
}

/** True when the element is in a group not yet entered: the click goes into it. */
function enter(kit: Kit, id: string): boolean {
  const byId = new Map(kit.store.doc.all().map((one) => [one.id, one]));
  const top = unitOf(byId, id, kit.ui.getState().inside);
  if (top === id) return false;
  kit.ui.setState({ inside: top });
  select(kit, [id]);
  return true;
}

export function doubleClick(kit: Kit, at: Point): void {
  if (kit.ui.getState().tool !== 'select') return;
  const hit = hitTest(kit, at);
  if (!hit || hit.isGround) place(kit, 'sticky', [at[0] - 80, at[1] - 80, 160, 160]);
  else if (!enter(kit, hit.element.id)) act(kit, hit.element);
}
