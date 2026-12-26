// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pipeline the user asked to see before the Pipelines view was open (a row of the project's Overview): the view opens
// its page when it comes on screen, which says why when GitLab has no such pipeline any more.
import { Wanted } from '../../git-workspace/wanted';

export interface WantedPipeline {
  id: number;
  /** GitLab does not know it any more: what the user pressed shows an old state. */
  onGone: () => void;
}

export const wantedPipelines = new Wanted<WantedPipeline>();
