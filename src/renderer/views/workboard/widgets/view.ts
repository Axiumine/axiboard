// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// view.ts — what the view of a widget is given, and what the registry of the views says of each.
import type { ComponentType } from 'react';
import type { ElementWith } from '../../../../../shared/src/workboard/types';
import type { WidgetAnswer } from '../../../../../shared/src/workboard/widgets/requests';
import type { WidgetData } from '../../../../../shared/src/workboard/widgets/widget';
import type { OpenTarget, PartTarget, WorkboardHost } from '../host';

/** Where a widget opens: written in where it stands, beside the board, or in a window of its own. */
export type Place = 'here' | 'beside' | 'window';

export interface WidgetViewProps {
  element: ElementWith<'widget'>;
  data: WidgetData;
  /** What `read` gave: loading, missing and errors are drawn before a view is. */
  value: unknown;
  host: WorkboardHost;
  projectId: string;
  /** The file it shows, when it shows one. */
  target: OpenTarget | null;
  isSelected: boolean;
  reload: () => void;
  act: (action: Readonly<Record<string, unknown>>) => Promise<WidgetAnswer>;
  open: (place?: Place) => void;
  /** Keeps other data in the widget, as a change of the board's that can be undone. */
  keep: (data: WidgetData) => void;
}

export interface WidgetView {
  /** What it shows in its card; with none, the card says what it is. */
  View: ComponentType<WidgetViewProps> | null;
  /** Where a double click opens it, or what another part of the Workboard shows for it. */
  opens: Place | ((data: WidgetData) => PartTarget);
  /** Its editor writes the file, through the widget's `act` with the text and the version read. */
  saves?: boolean;
}
