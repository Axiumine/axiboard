// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback } from 'react';
import { create } from 'zustand';

import type { Editors } from '@/files/editors/model';
import type { ActivityPeriod, ActivityView, PickedSignal } from '@/activity/model';
import type { GitlabView } from '@/gitlab/model';
import type { ImpactAgainst } from '@axiboard/shared/knowledge-view';
import type { GitView, KnowledgeView, ProjectTab, ScrollKey, SessionsMode, SessionView } from './tabs';

/**
 * What a project page remembers while the app runs: the tab it was on and
 * each tab's scroll offset. Later tabs add their own fields (selected file,
 * repository, ...), so this type is meant to grow.
 */
export type ProjectUi = {
  tab: ProjectTab;
  /** The Git tab's view: History (the default), or another the shown repository has. */
  gitView?: GitView;
  /**
   * The repository (folder path) the Git tab's views share, as on the desktop: the primary one, which Actions
   * shows alone and the toolbar of History acts on.
   */
  gitRepo?: string;
  /** Every repository History, Pull Requests and Worktrees show together (the primary among them); one, or none yet, is just `gitRepo`. */
  gitRepos?: string[];
  /** Node Knowledge: the view and the attached folder it shows. */
  knowledgeView?: KnowledgeView;
  knowledgeFolder?: string;
  /** What the Impact view was asked from the Git tab, until it starts it: a new object at each ask. */
  knowledgeImpact?: { against: ImpactAgainst; ref: string } | null;
  /** Activity: the period and the view the tab shows, the session whose timeline is open, and the signal whose actions the search shows. */
  activityPeriod?: ActivityPeriod;
  activityView?: ActivityView;
  activitySession?: string | null;
  activitySignal?: PickedSignal | null;
  /** GitHub: the remote chosen per repository (folder path), when there are several. */
  pullRemotes?: Record<string, string>;
  /** What the bar of the GitLab view showed, while GitLab was one view (parseGitView reads it). */
  gitlabView?: GitlabView;
  /** GitLab: the remote chosen per repository (folder path), when there are several. */
  gitlabRemotes?: Record<string, string>;
  /** The phase of the plan a widget asked to see, until the Plan tab shows it: a new object at each ask. */
  planPhase?: { id: string } | null;
  /** The part of the Settings tab a widget asked to see, until that tab shows it: a new object at each ask. */
  settingsPart?: { part: 'activity' } | null;
  /** The session the Session tab shows; it outlives a switch to another tab, as on the desktop. */
  session?: string | null;
  /** The chat or the terminal, as last chosen for the project's sessions. */
  sessionView?: SessionView;
  /** Whether the Sessions tab shows that session or the cards of the project's sessions. */
  sessionsMode?: SessionsMode;
  scroll: Partial<Record<ScrollKey, number>>;
  /** Files tab: the folder whose tab is open, and per folder the open subfolders and the file shown. */
  files?: FilesUi;
};

/** `editors`: the files open beside the tree, where there is room for them (files/editors). */
export type FilesUi = { root?: string; expanded?: Record<string, string[]>; selected?: Record<string, string | null>; editors?: Editors };

const DEFAULT_UI: ProjectUi = Object.freeze({ tab: 'overview', scroll: Object.freeze({}) }) as ProjectUi;

type ProjectUiStore = {
  byProject: Record<string, ProjectUi>;
  /** A project's state, or the defaults for one never opened. */
  get(projectId: string): ProjectUi;
  /** Shallow-merge `partial` into a project's state; other projects are untouched. */
  patch(projectId: string, partial: Partial<ProjectUi>): void;
};

export const useProjectUiStore = create<ProjectUiStore>((set, getState) => ({
  byProject: {},
  get: (projectId) => getState().byProject[projectId] ?? DEFAULT_UI,
  patch: (projectId, partial) => set((state) => ({ byProject: { ...state.byProject, [projectId]: { ...(state.byProject[projectId] ?? DEFAULT_UI), ...partial } } })),
}));

/**
 * A project's remembered UI state and the function that updates it. Pass a
 * `selector` to subscribe to only what you render: the component then
 * re-renders when that value changes, not on every patch (scroll offsets,
 * other tabs' fields).
 */
export function useProjectUi(projectId: string): [ProjectUi, (partial: Partial<ProjectUi>) => void];
export function useProjectUi<T>(projectId: string, selector: (ui: ProjectUi) => T): [T, (partial: Partial<ProjectUi>) => void];
export function useProjectUi(projectId: string, selector?: (ui: ProjectUi) => unknown): [unknown, (partial: Partial<ProjectUi>) => void] {
  const value = useProjectUiStore((s) => {
    const ui = s.byProject[projectId] ?? DEFAULT_UI;
    return selector ? selector(ui) : ui;
  });
  const patch = useProjectUiStore((s) => s.patch);
  const patchProject = useCallback((partial: Partial<ProjectUi>) => patch(projectId, partial), [patch, projectId]);
  return [value, patchProject];
}

/** Remember how far a tab is scrolled, without disturbing the other tabs' offsets. */
export function rememberScroll(projectId: string, tab: ScrollKey, offset: number): void {
  const { get, patch } = useProjectUiStore.getState();
  patch(projectId, { scroll: { ...get(projectId).scroll, [tab]: offset } });
}
