// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of the Git Graph's context menus (menus.ts): an item, and what the History gives a menu builder.
import type { MenuItem } from '../../../ui/menu-model';

/** An item of a Git Graph menu: showContextMenu's, with the id the menu visibility preferences name it by and the state of a toggle. */
export interface GgMenuItem extends MenuItem {
  id?: string;
  checked?: boolean;
}

export interface GgRemote {
  name: string;
  url?: string;
}
export interface GgHead {
  hash?: string | null;
  branch?: string | null;
}
export interface GgCommit {
  hash?: string;
  shortHash?: string;
  subject?: string;
  parents?: string[];
  children?: { hash?: string; parents?: string[] }[];
}
export interface GgFile {
  path: string;
  relativePath?: string;
  absolutePath?: string;
  status?: string;
  existsOnDisk?: boolean;
  isWorkingTreeSide?: boolean;
  isHistoricalSingleCommit?: boolean;
  revisionHash?: string;
  revisionShortHash?: string;
}
export interface GgTag {
  name: string;
  hash?: string;
  annotated?: boolean;
}
export type SelectedBranchKeys = 'all' | Set<string> | string[] | null;
export interface IssueLinking {
  regex?: string;
  url?: string;
}
export interface PullRequestProvider {
  kind?: string;
  name?: string;
  templateUrl?: string;
  sourceRemote?: string;
  destRemote?: string;
  destBranch?: string;
}

/** What the History view gives a menu builder (the fields each menu reads). */
export interface MenuCtx {
  projectId?: string;
  folderPath?: string;
  refresh?: () => void;
  onActionError?: (message: string) => void;
  head?: GgHead;
  remotes?: GgRemote[];
  localBranches?: { name: string; hash?: string }[];
  selectedBranchKeys?: SelectedBranchKeys;
  onSelectBranch?: (key: string | undefined) => void;
  onUnselectBranch?: (key: string | undefined) => void;
  issueLinking?: IssueLinking | null;
  pullRequestProvider?: PullRequestProvider | null;
  defaultBranch?: string;
  defaultRemoteName?: string;
  dialogDefaults?: Record<string, unknown> | null;
  contextMenuActionsVisibility?: Record<string, Record<string, unknown> | undefined>;
  onColumnVisibilityChange?: (column: string, visible: boolean) => void;
  onCommitsOrderChange?: (order: string) => void;
  /** The Uncommitted Changes in a window of their own (its id and name kept from when it opened the Changes view). */
  onOpenSourceControlView?: () => void;
  /** All that the checked-out branch has more than its main one, in that window; none where there is no such thing. */
  onSeeBranchChanges?: () => void;
  codeReview?: { key?: string; reviewedPaths?: Set<string> } | null;
  onMarkFileReviewed?: (path: string | undefined, reviewed: boolean) => void;
  onViewDiff?: (file: Partial<GgFile>) => void;
  onViewFileAtRevision?: (file: Partial<GgFile>) => void;
  onViewDiffWithWorkingFile?: (file: Partial<GgFile>) => void;
  onOpenFile?: (file: Partial<GgFile>) => void;
  compareBase?: { hash: string; label: string } | null;
  isChecked?: (hash: string | undefined) => boolean;
  onSelectForCompare?: (hash: string | undefined) => void;
  onCompare?: (hash: string | undefined) => void;
  hasUntrackedFiles?: boolean;
  tags?: string[];
  commit?: GgCommit;
  /** The branch of the commit (shared/src/git-graph-branch-name.ts); absent when it is not known. */
  branchName?: string | undefined;
  localBranch?: { name: string; hash?: string };
  remoteBranch?: { remote: string; name: string; hash?: string };
  remoteBranchesByLocalName?: Record<string, { remote: string }[]>;
  tag?: GgTag;
  stash?: { hash?: string; index?: number; ref?: string; branch?: string; message?: string };
  file?: GgFile;
  columnHeader?: { columnVisibility?: Record<string, boolean>; commitsOrder?: string };
  link?: { url?: string };
  [key: string]: unknown;
}
