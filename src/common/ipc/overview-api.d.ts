// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project's Overview reads and saves of its layout, the sources its widgets read, and when the project is seen
// (src/main/overview/ipc.ts).

import type { SourceAnswer, SourceData, SourceName } from '../../../shared/src/overview/sources';
import type { OverviewLayout } from '../../../shared/src/overview/types';
import type { OverviewLayoutDto, ResetOverviewLayoutAnswer, SaveOverviewLayoutAnswer, SeeProjectAnswer } from '../../../shared/src/remote/dto-overview';

/** The part of window.api for the Overview (types.d.ts has the rest). */
export interface OverviewApi {
  getOverviewLayout(projectId: string): Promise<OverviewLayoutDto | { error: string }>;
  /** Saves the layout of a project, or with null the common one, from the revision it was read with. */
  saveOverviewLayout(projectId: string | null, layout: OverviewLayout, revision: number): Promise<SaveOverviewLayoutAnswer>;
  /** Removes the project's own layout: it follows the common one again. */
  resetOverviewLayout(projectId: string): Promise<ResetOverviewLayoutAnswer>;
  /** A layout was saved or removed: a project's, or with null the common one. Read it again. */
  onOverviewLayoutChanged(callback: (projectId: string | null) => void): () => void;
  /** What a source of the project says. The main process reads it once for every window; `force` reads it again now, if the last read was not a moment ago. */
  readOverviewSource<S extends SourceName>(projectId: string, source: S, opts?: { force?: boolean }): Promise<SourceAnswer<SourceData[S]>>;
  /** These sources of a project changed, or with null of every project. Read again the ones on screen. */
  onOverviewSourceChanged(callback: (projectId: string | null, sources: SourceName[]) => void): () => void;
  /** The project came into view (again about once a minute while it stays there), or with false was left. */
  seeProject(projectId: string, inView: boolean): Promise<SeeProjectAnswer>;
}
