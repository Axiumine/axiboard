// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lines of the commit graph for the widget of the latest commits: those the History draws, with the style and the
// colours the user gave them there. The widget gets them through grid-deps.ts, as the Git tab imports the project page.
import type { GraphCommit } from '../../../../shared/src/overview/sources-git';
import { gitGraphRenderGraphSvg, gitGraphResolveLayoutFn } from '../git-graph/render';
import { gitGraphApplyGlobalPrefsToState } from '../git-graph/settings/settings';
import { gitGraphApi, gitGraphState } from '../git-graph/state';
import type { LineSize } from './grid-deps';

export function graphLines(projectId: string, commits: readonly GraphCommit[], size: LineSize): string {
  const { graphStyle, graphColours } = gitGraphState(projectId);
  const rows = commits.map(({ hash, parents, refs }) => ({ hash, parents, isHead: refs.some(({ kind }) => kind === 'head') }));
  return gitGraphRenderGraphSvg(rows, gitGraphResolveLayoutFn()(rows), { ...size, style: graphStyle, palette: graphColours });
}

/** They are read with the History, which may not have been opened yet. */
export async function readGraphStyle(projectId: string): Promise<void> {
  const state = gitGraphState(projectId);
  if (state.globalPrefs) return;
  const answer = await gitGraphApi('getGitGraphGlobalPreferences').catch(() => null);
  if (answer?.ok) gitGraphApplyGlobalPrefsToState(state, answer.preferences);
}
