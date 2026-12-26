// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// vcs-id.ts — which version control a project's tab reads.
//
// The Mercurial tab draws the same views as the Git tab. It gives them the project's id scoped to Mercurial
// ("hg:<id>"), so every state a view keeps per project is Mercurial's own, and main routes the calls that carry
// it to the Mercurial side. A plain id is Git's, as before.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
export type Vcs = 'git' | 'hg';

const HG_SCOPE = 'hg:';

function hgProjectId(projectId: string): string {
  return projectId.startsWith(HG_SCOPE) ? projectId : HG_SCOPE + projectId;
}

function splitVcsId(id: unknown): { vcs: Vcs; projectId: string } {
  const text = typeof id === 'string' ? id : '';
  return text.startsWith(HG_SCOPE) ? { vcs: 'hg', projectId: text.slice(HG_SCOPE.length) } : { vcs: 'git', projectId: text };
}

export { hgProjectId, splitVcsId };
