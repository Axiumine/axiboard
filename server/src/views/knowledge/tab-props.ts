// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each part of the code graph view is given.
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { ViewTarget } from '../../ui/contract';

export interface TabProps {
  readonly projectId: string;
  /** The folder whose graph shows. */
  readonly folder: KnowledgeFolder;
  readonly status: KnowledgeStatus;
  readonly focused: boolean;
  /** Reads the status again, after an action. */
  readonly reload: () => void;
  readonly pick: (folder: string) => void;
  /** What another view asks the tab to show (kept.ts, useRequest). */
  readonly focusOn: ViewTarget['focusOn'];
}
