// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// registry.ts — the widgets a board can hold. A new one is a line here, one in the registry of the views
// (src/renderer/views/workboard/widgets) and one in that of the computer (src/main/workboard/widgets): the types ask for all
// three. Nothing else has to know of it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { WidgetProps } from '../types';
import { diagram, layout } from './drawings';
import { file, markdown } from './files';
import { table } from './table';
import type { WidgetData, WidgetDef } from './widget';

const WIDGET_IDS = ['markdown', 'file', 'diagram', 'layout', 'table'] as const;
type WidgetId = (typeof WIDGET_IDS)[number];

const WIDGETS: Readonly<{ [Id in WidgetId]: WidgetDef<Id> }> = { markdown, file, diagram, layout, table };

const isWidgetId = (id: unknown): id is WidgetId => WIDGET_IDS.some((known) => known === id);

/** A widget as this app reads it; null for one it does not know, or that a newer version wrote: that one is left as it is. */
function readWidget({ widget, v, data }: WidgetProps): { def: WidgetDef<WidgetId>; data: WidgetData } | null {
  if (!isWidgetId(widget)) return null;
  const def: WidgetDef<WidgetId> = WIDGETS[widget];
  if (v > def.version) return null;
  const now = v < def.version ? (def.upgrade?.(data, v) ?? null) : data;
  return now && def.check(now) === null ? { def, data: now } : null;
}

/** What is wrong with a widget that is to be put on a board; null when nothing is, or when it is one of a newer version. */
function checkWidget({ widget, v, data }: WidgetProps): string | null {
  if (!isWidgetId(widget)) return null;
  const def: WidgetDef<WidgetId> = WIDGETS[widget];
  return v === def.version ? def.check(data) : null;
}

export type { WidgetId };
export { WIDGETS, WIDGET_IDS, checkWidget, isWidgetId, readWidget };
