// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets' parts on the computer, by their ids: null for one that has none (shared/src/workboard/widgets/registry.ts).
import type { WidgetId } from '../../../../shared/src/workboard/widgets/registry';
import { diagramPart, layoutPart } from './drawings';
import { filePart, markdownPart } from './files';
import type { WidgetPart } from './part';
import { tablePart } from './table';

export const WIDGET_PARTS: Readonly<Record<WidgetId, WidgetPart | null>> = { markdown: markdownPart, file: filePart, diagram: diagramPart, layout: layoutPart, table: tablePart };
