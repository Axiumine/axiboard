// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project's Overview reads and saves of its layout (src/main/overview/ipc.ts).

import type { OverviewLayout } from '../../../shared/src/overview/types';
import type { OverviewLayoutDto, ResetOverviewLayoutAnswer, SaveOverviewLayoutAnswer } from '../../../shared/src/remote/dto-overview';

/** The part of window.api for the Overview (types.d.ts has the rest). */
export interface OverviewApi {
  getOverviewLayout(projectId: string): Promise<OverviewLayoutDto | { error: string }>;
  /** Saves the layout of a project, or with null the common one, from the revision it was read with. */
  saveOverviewLayout(projectId: string | null, layout: OverviewLayout, revision: number): Promise<SaveOverviewLayoutAnswer>;
  /** Removes the project's own layout: it follows the common one again. */
  resetOverviewLayout(projectId: string): Promise<ResetOverviewLayoutAnswer>;
  /** A layout was saved or removed: a project's, or with null the common one. Read it again. */
  onOverviewLayoutChanged(callback: (projectId: string | null) => void): () => void;
}
