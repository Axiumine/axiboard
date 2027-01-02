// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a widget does on the computer: reads what it shows, changes it, says what there is to choose from, and makes what a
// new one will show. A widget that only holds what is on the board has no part here.
import type { Author } from '../../../../shared/src/workboard/types';
import type { WidgetChoice } from '../../../../shared/src/workboard/widgets/requests';
import type { WidgetData } from '../../../../shared/src/workboard/widgets/widget';
import type { FolderFiles } from '../../quick-open';

/** Where it does it, and for whom. */
export interface WidgetPlace {
  project: { id: string; root: string };
  /** The folders attached to the project. */
  folders: readonly string[];
  by: Author;
  /** The names of the files of these folders. */
  listFiles: (folders: string[]) => Promise<FolderFiles[]>;
}
export type Fields = Readonly<Record<string, unknown>>;

/** What `make` made: what the widget holds, and the file to take away again should the widget not get on the board. */
export interface MadeWidget {
  data: WidgetData;
  file?: string;
}

export interface WidgetPart {
  read?(place: WidgetPlace, data: WidgetData): unknown;
  act?(place: WidgetPlace, data: WidgetData, action: Fields): unknown;
  list?(place: WidgetPlace, query: string): Promise<WidgetChoice[]>;
  make?(place: WidgetPlace, fields: Fields): MadeWidget;
  /**
   * Changes what it shows, for an agent: `fields` has the new content and the `version` that was read. The answer takes
   * the change back.
   */
  rewrite?(place: WidgetPlace, data: WidgetData, fields: Fields): () => void;
}
