// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the "New worktree" dialog (worktrees-create.tsx, which gives them out again): what main answers,
// what the form holds and submits, and what the tab gives the steps after it.
import type { WtOption } from './WtCreateParts';
import type { WorktreeRepo, WtNotice } from './worktrees-list';

/** What main's listWorktreeBranches answers. */
export interface WtBranches {
  ok?: boolean; hg?: boolean;
  error?: string;
  mainBranch?: string | null;
  local: { name: string }[];
  remote: { name: string; remote: string }[];
  checkedOut: Record<string, string>;
}

export interface CreateBranchOptions {
  start: string;
  detach: string;
  existing: string;
  remote: string;
}

/** The options of one select and the one chosen. */
export interface OptionList {
  items: readonly WtOption[];
  selected: string;
}

/** What #wt-c-start, #wt-c-detach, #wt-c-existing and #wt-c-remote hold once the branches are read. */
export interface CreateBranchLists {
  start: OptionList;
  detach: OptionList;
  existing: OptionList;
  remote: OptionList;
}

/** What the form holds, read from its controls. */
export interface CreateFormValues {
  mode: string;
  branch: string;
  start: string;
  existing: string;
  remote: string;
  local: string;
  detach: string;
  path: string;
  attach: boolean;
  /** Indexes (data-env) of the checked local files. */
  envChecked: readonly number[];
  post: boolean;
  after: string;
}

export interface CreateSpec {
  repoPath: string;
  mode: string;
  path: string;
  attach: boolean;
  branch?: string;
  startPoint?: string;
  remoteBranch?: string;
  copyEnv: string[];
}

export type CreateSubmit =
  | { error: string }
  | { spec: CreateSpec; runPost: boolean; after: string };

/** What createWorktree answers when it worked. */
export interface CreatedWorktree {
  worktree: { path: string; branch?: string | null };
  copied?: string[];
  attached?: boolean;
  warnings?: string[];
  postCreateCmd?: string;
}

export interface CreateOutcome {
  result: CreatedWorktree;
  runPost: boolean;
  after: string;
}

/** What wtAfterCreate needs from the tab: the preload call, the notice, the reload and the session start. */
export interface AfterCreateDeps {
  api(name: string, ...args: unknown[]): Promise<{ ok?: boolean; error?: string; output?: string } | null | undefined>;
  setNotice(notice: WtNotice): void;
  reload(): Promise<unknown>;
  startSession(wt: { path: string }, runtime: string): Promise<unknown>;
}

export type ApiAnswer = { ok?: boolean; error?: string; path?: string; files?: string[]; defaults?: string[] } & Record<string, unknown>;

/** The tab's preload call (legacy wtApi): a missing method or a throw comes back as { error }. */
export type CreateApi = (name: string, ...args: unknown[]) => Promise<ApiAnswer | null | undefined>;

export interface CreateFormUi {
  dialog: HTMLElement;
  setError(text: string): void;
}

export interface CreateFormContext {
  projectId: string;
  repos: readonly WorktreeRepo[];
  start: WorktreeRepo;
  api: CreateApi;
}

export interface CreateFormHandle {
  /** What the confirm button runs: the error to show, or the outcome. */
  submit(): Promise<{ error: string } | { result: CreatedWorktree; runPost: boolean; after: string }>;
}
