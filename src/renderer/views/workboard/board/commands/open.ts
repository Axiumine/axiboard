// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open.ts — opening what a widget shows: written in where it stands, beside the board, or in a window of its own.
import type { BoardElement, ElementWith } from '../../../../../../shared/src/workboard/types';
import { isWidgetId, readWidget } from '../../../../../../shared/src/workboard/widgets/registry';
import type { PartTarget } from '../../host';
import { targetOf } from '../../widgets/reading';
import { WIDGET_VIEWS } from '../../widgets/registry';
import type { Place } from '../../widgets/view';
import type { Kit } from '../kit';
import { tell } from '../session/select';

/** What another part of the Workboard shows for it, when it is not a file. */
export function partOf({ props }: ElementWith<'widget'>): PartTarget | null {
  const known = readWidget(props);
  const opens = known && WIDGET_VIEWS[known.def.id].opens;
  return known && typeof opens === 'function' ? opens(known.data) : null;
}

function placeOf(element: ElementWith<'widget'>, asked: Place | undefined): Place {
  const { widget } = element.props;
  const usual = isWidgetId(widget) ? WIDGET_VIEWS[widget].opens : 'window';
  const place = asked ?? (typeof usual === 'string' ? usual : 'window');
  // A locked element is not written in.
  return place === 'here' && element.lock ? 'beside' : place;
}

/** With no place, where that widget opens by a double click. */
export function openWidget(kit: Kit, element: BoardElement, asked?: Place): void {
  if (element.kind !== 'widget') return;
  const part = partOf(element);
  if (part) {
    kit.host.show(part);
    return;
  }
  const known = readWidget(element.props);
  const target = known ? targetOf(known.data) : null;
  if (!target) {
    tell(kit, 'There is nothing to open.');
    return;
  }
  const where = placeOf(element, asked);
  if (where === 'window') {
    kit.ui.setState({ editor: null });
    kit.host.open(kit.projectId, target);
  } else kit.ui.setState({ editor: { id: element.id, where } });
}
