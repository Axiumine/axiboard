// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A click on a row of a menu the scheduled tasks scenarios (schedules.fixtures.ts) were shown.
import { callPage, jsonList } from '../read';

/** Call the item at `path` (labels, through submenus) of a menu, as a click does. */
export function pick(items: unknown[], ...path: string[]): unknown {
  let rows = jsonList(items);
  let item: Record<string, unknown> | undefined;
  for (const label of path) {
    item = rows.find((one) => one.label === label);
    if (!item) throw new Error(`fixtures: no menu item ${label}`);
    rows = jsonList(item.submenu || []);
  }
  return item?.onClick ? callPage(item, 'onClick') : undefined;
}
