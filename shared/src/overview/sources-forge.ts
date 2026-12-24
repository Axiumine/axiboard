// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-forge.ts — what the sources of GitHub and GitLab answer, besides the open pull requests (PullsSource in
// sources.ts). Titles, names and labels were written by anybody: they come here on one line and without control
// characters, and are drawn as text.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { PullItem, RepoPart } from './sources';

type ForgeService = 'github' | 'gitlab';

/** An open one of the user's own, or one that waits for the user's review. One that is both is the user's own. */
type OpenMine = PullItem & { role: 'own' | 'review' };
/** One that was merged lately, whoever opened it: the question about the user's own brings the last ones of each repository. */
type MergedPull = Pick<PullItem, 'service' | 'repoPath' | 'number' | 'title' | 'author'> & { role: 'merged'; mergedAt: string | null; /** Its page, on GitHub. */ url?: string };
type MineItem = OpenMine | MergedPull;
/** Those of the project's repositories only. */
type MineSource = { parts: RepoPart<MineItem>[] };

/** Two open pull requests of a repository that change the same files, the older one first. */
type OverlapItem = {
  service: ForgeService;
  repoPath: string;
  first: { number: number; title: string };
  second: { number: number; title: string };
  /** How many files they have in common, among those read. */
  files: number;
};
type OverlapsSource = { parts: RepoPart<OverlapItem>[] };

type IssueItem = {
  service: ForgeService;
  repoPath: string;
  number: number;
  title: string;
  labels: string[];
  comments: number;
  createdAt: string | null;
};
/** The open ones, or those of them that are assigned to the user. */
type IssuesSource = { parts: RepoPart<IssueItem>[] };

/** How a run ended, or where it is. `none` says nothing of the code: it was cancelled or skipped. `waiting` is for a person. */
type RunVerdict = 'passed' | 'failed' | 'none' | 'running' | 'waiting';

/** A run of a workflow, or a pipeline of GitLab. */
type RunItem = {
  service: ForgeService;
  repoPath: string;
  id: number;
  number: number | null;
  /** Empty for a pipeline that has no name. */
  workflow: string;
  title: string;
  branch: string;
  verdict: RunVerdict;
  /** The verdict in the word of its service: “passed”, “timed out”, “queued”. */
  word: string;
  startedAt: string | null;
  /** How long it took, in milliseconds; null while it is not over, and when nobody says. */
  took: number | null;
};
type RunsSource = { parts: RepoPart<RunItem>[] };

/** The last runs of a repository's default branch, newest first. */
type BranchHealth = { branch: string; runs: RunItem[] };
/** One item for each repository; none for one with no branch yet. */
type HealthSource = { parts: RepoPart<BranchHealth>[] };

/** The latest deployment of an environment that says something: what is live there, what waits, runs or failed since. */
type DeployItem = {
  repoPath: string;
  id: number;
  environment: string;
  /** The branch or the tag, else the commit. */
  version: string;
  state: 'live' | 'waiting' | 'running' | 'failed';
  createdAt: string | null;
  /** The run that made it; null when it was not one of GitHub Actions. */
  runId: number | null;
};
type DeploymentsSource = { parts: RepoPart<DeployItem>[] };

/** The merge requests of the repositories on GitLab, with their pipelines. */
type GitLabSource = { parts: RepoPart<PullItem>[] };

export type {
  BranchHealth, DeployItem, DeploymentsSource, ForgeService, GitLabSource, HealthSource, IssueItem, IssuesSource, MergedPull, MineItem, MineSource, OpenMine,
  OverlapItem, OverlapsSource, RunItem, RunsSource, RunVerdict,
};
