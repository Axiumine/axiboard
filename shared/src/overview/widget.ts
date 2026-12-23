// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// widget.ts — what a widget is: its place in the catalogue, the sources it reads and the view it makes of them.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { WidgetId } from './catalog';
import type { SourceAnswer, SourceData, SourceName } from './sources';
import type { Action, Body, CatalogEntry, WidgetView } from './types';

/** What a view is made of: the answers there are so far, and the time now. */
interface WidgetInput {
  sources: { [S in SourceName]?: SourceAnswer<SourceData[S]> };
  now: number;
}

interface WidgetDef extends CatalogEntry<WidgetId> {
  sources: readonly SourceName[];
  /** The shape of its content, drawn in grey until its sources are read. */
  shape: Body['kind'];
  /** What its “Open” and its “+N more” do, when they do not just open its tab. */
  opens?: Action;
  view(input: WidgetInput): WidgetView;
}

export type { WidgetDef, WidgetInput };
