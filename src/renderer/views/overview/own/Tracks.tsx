// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project page's cards of the tracks (project-page/TrackCard.tsx), as many as there are: they scroll inside the widget.
import type { ReactElement } from 'react';
import { gridDeps } from '../grid-deps';
import type { OwnProps } from './index';

export function Tracks({ project }: OwnProps): ReactElement {
  const { TrackCards, newTrack } = gridDeps;
  return (
    <div className="ov-w-tracks">
      <TrackCards project={project} />
      <button
        type="button"
        className="ov-w-link ov-w-new-track"
        onClick={() => {
          newTrack(project);
        }}
      >
        New track…
      </button>
    </div>
  );
}
