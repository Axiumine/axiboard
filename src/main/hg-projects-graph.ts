// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-projects-graph.ts — the History's calls on a Mercurial repository (hg-graph.ts, hg-actions.ts), by the names
// projects.ts gives Git's. The repository settings and the avatars are the same for both (git-graph-service.ts).

import type { Method } from './ipc/handler-types';
import * as hgGraph from './hg-graph';
import { runHgAction, cancelHgAction } from './hg-actions';
import { messageOf } from '../common/unknown-values';

/** What both version controls keep in git-graph-service.ts. */
export type SharedGraph = Record<
  | 'getGitGraphRepoConfig' | 'setGitGraphRepoConfig' | 'trustGitGraphRepoConfig' | 'exportGitGraphRepoConfig'
  | 'setGitGraphAvatarsSelfHostedGitLabHost' | 'getGitGraphAvatarUrl',
  Method
>;

interface GraphCallsDeps {
  /** A call on one of the project's repositories, checked first. */
  onFolder: (call: (dir: string, ...rest: unknown[]) => unknown) => Method;
  send: (channel: string, ...args: unknown[]) => void;
  graph: SharedGraph;
}

/** A string the page sent, or null when it sent none. */
const stated = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** The reads of the History. */
function readCalls({ onFolder }: GraphCallsDeps): Record<string, Method> {
  return {
    projectGitGraph: onFolder((dir, opts) => {
      hgGraph.ensureRepoWatch(dir).catch((err: unknown) => console.info('[hg] no watch of', dir, messageOf(err)));
      return hgGraph.getProjectGitGraph(dir, opts || {});
    }),
    projectGitGraphCommitDetail: onFolder((dir, hash) => hgGraph.getGitGraphCommitDetail(dir, String(hash))),
    projectGitGraphCompareDetail: onFolder((dir, from, to) => hgGraph.getGitGraphCompareDetail(dir, String(from), stated(to) ?? undefined)),
    projectGitGraphFileAtRevision: onFolder((dir, rev, file) => hgGraph.getGitGraphFileAtRevision(dir, String(rev), String(file))),
    projectGitGraphFileDiffBetween: onFolder((dir, from, to, file) => hgGraph.getGitGraphFileDiffBetween(dir, String(from), stated(to), String(file))),
    projectGitGraphUserDetails: onFolder((dir) => hgGraph.getGitGraphUserDetails(dir)),
    projectGitGraphRemotes: onFolder((dir) => hgGraph.getGitGraphRemotes(dir)),
    projectGitGraphTagDetails: onFolder((dir, tag) => hgGraph.getGitGraphTagDetails(dir, String(tag))),
  };
}

/** The settings, the avatars and the actions. */
function writeCalls({ onFolder, send, graph }: GraphCallsDeps): Record<string, Method> {
  return {
    projectGitGraphRepoConfig: onFolder((dir) => graph.getGitGraphRepoConfig(dir)),
    setProjectGitGraphRepoConfig: onFolder((dir, patch) => graph.setGitGraphRepoConfig(dir, patch || {})),
    trustProjectGitGraphRepoConfig: onFolder((dir, trusted) => graph.trustGitGraphRepoConfig(dir, !!trusted)),
    exportProjectGitGraphRepoConfig: onFolder((dir) => graph.exportGitGraphRepoConfig(dir)),
    setProjectGitGraphAvatarsSelfHostedGitLabHost: onFolder((dir, host) => graph.setGitGraphAvatarsSelfHostedGitLabHost(dir, host)),
    projectGitGraphAvatarUrl: onFolder((dir, email) => graph.getGitGraphAvatarUrl(dir, email)),
    runProjectGitGraphAction: onFolder((dir, action, params) => {
      const actionId = stated(action) ?? '';
      return runHgAction(dir, actionId, (params || {}) as Parameters<typeof runHgAction>[2], {
        onProgress: (text: string) => send('git-graph-action-progress', { folderPath: dir, actionId, text }),
      });
    }),
    cancelProjectGitGraphAction: onFolder((dir, action) => cancelHgAction(dir, stated(action) ?? '')),
  };
}

function hgGraphCalls(deps: GraphCallsDeps): Record<string, Method> {
  return { ...readCalls(deps), ...writeCalls(deps) };
}

export { hgGraphCalls };
