// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// registry.tsx — what each widget shows on the board, and where it opens. The types ask for a line here for each widget of
// the shared registry (README.md of this folder).
import type { WidgetId } from '../../../../../shared/src/workboard/widgets/registry';
import { DrawingView } from './DrawingView';
import { FileView } from './file/FileView';
import { MarkdownView } from './markdown/MarkdownView';
import { TableView, tableOf } from './table/TableView';
import type { WidgetView } from './view';

export const WIDGET_VIEWS: Readonly<Record<WidgetId, WidgetView>> = {
  markdown: { View: MarkdownView, opens: 'here', saves: true },
  file: { View: FileView, opens: 'beside' },
  diagram: { View: DrawingView, opens: 'window' },
  layout: { View: DrawingView, opens: 'window' },
  table: { View: TableView, opens: tableOf },
};
