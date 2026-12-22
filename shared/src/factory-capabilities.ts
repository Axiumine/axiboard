// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each provider can do for a stage, in one place: the engine, the stage runner and the settings read this record where
// they once compared provider names, so a provider that learns a new thing (a graph server for Codex) is
// one line here. Pure: no I/O.
import type { StageProvider } from './factory-types';

interface ProviderCapabilities {
  /** A later round of a builder can go on in the conversation the first one started. */
  resume: boolean;
  /** It can be the builder: edit the worktree and commit in it. */
  canCommit: boolean;
  /** It is given the code graph server (the others are told to use their own file tools). */
  graph: boolean;
  /** It can judge a stage that only reads, with its rules cutting everything else off. */
  readOnlyJudge: boolean;
}

const CAPABILITIES: Readonly<Record<StageProvider, ProviderCapabilities>> = {
  claude: { resume: true, canCommit: true, graph: true, readOnlyJudge: true },
  codex: { resume: true, canCommit: true, graph: false, readOnlyJudge: true },
  // OpenCode's builder keeps its conversation in a database of its job; a judge keeps none.
  opencode: { resume: true, canCommit: true, graph: false, readOnlyJudge: true },
};

function capabilitiesOf(provider: StageProvider): ProviderCapabilities {
  return CAPABILITIES[provider];
}

export { capabilitiesOf };
export type { ProviderCapabilities };
