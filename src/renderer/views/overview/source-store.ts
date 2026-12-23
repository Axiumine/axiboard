// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of each project as this window has them: shared/src/overview/source-store.ts says when each is asked for.
import { SourceStores, type SourceStore } from '../../../../shared/src/overview/source-store';
import { textIn } from '../../../common/unknown-values';

const stores = new SourceStores({
  ask: (projectId, name, force) => window.api.readOverviewSource(projectId, name, { force }),
  isInSight: () => document.visibilityState !== 'hidden',
  textIn,
});

/** The store of a project, one for the window. */
export const sourcesOf = (projectId: string): SourceStore => stores.of(projectId);
