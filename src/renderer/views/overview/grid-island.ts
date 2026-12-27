// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's ties to the rest of the page (grid-deps.ts), made once when the page starts. Only islands/index.tsx
// imports this module, so what it imports closes no cycle.
import { optionalApi } from '../../state/optional-api';
import { call } from '../project-page/shell-page';
import { TrackCards } from '../project-page/TrackCard';
import { runAction, runForOverview } from './actions';
import { addFiles } from './added-files';
import { installOverviewLeaving } from './edit/leave';
import { graphLines, readGraphStyle } from './graph-lines';
import { gridDeps } from './grid-deps';

export function installOverviewGrid(): void {
  gridDeps.runAction = runAction;
  gridDeps.graphLines = graphLines;
  gridDeps.readGraphStyle = readGraphStyle;
  gridDeps.TrackCards = TrackCards;
  gridDeps.addFiles = addFiles;
  gridDeps.newTrack = (project) => {
    void call.promptNewTrack(project);
  };
  installOverviewLeaving();
  optionalApi()?.onTabWindowAction?.((action, sources) => {
    void runForOverview(action, sources);
  });
}
