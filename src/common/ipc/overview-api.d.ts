// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project's Overview reads and saves of its layout, the sources its widgets read, and when the project is seen
// (src/main/overview/ipc.ts).

import type { SourceAnswer, SourceData, SourceName } from '../../../shared/src/overview/sources';
import type { Action, OverviewLayout, ProjectTabKey } from '../../../shared/src/overview/types';
import type { ChooseRemoteAnswer, ChosenRemote, ForgeName, OverviewLayoutDto, ResetOverviewLayoutAnswer, SaveOverviewLayoutAnswer, SeeProjectAnswer } from '../../../shared/src/remote/dto-overview';

import type { ShownInWindow } from './session-map-api';

/** What the window of a tab does for another one of its project: an action of a widget, or starting to compose the Overview. */
export type TabWindowAction = Action | { op: 'edit-overview' } | ({ op: 'show-here' } & ShownInWindow);

/** The part of window.api for the Overview (types.d.ts has the rest). */
export interface OverviewApi {
  getOverviewLayout(projectId: string): Promise<OverviewLayoutDto | { error: string }>;
  /** Saves the layout of a project, or with null the common one, from the revision it was read with. */
  saveOverviewLayout(projectId: string | null, layout: OverviewLayout, revision: number): Promise<SaveOverviewLayoutAnswer>;
  /** Removes the project's own layout: it follows the common one again. */
  resetOverviewLayout(projectId: string): Promise<ResetOverviewLayoutAnswer>;
  /** A layout was saved or removed: a project's, or with null the common one. Read it again. */
  onOverviewLayoutChanged(callback: (projectId: string | null) => void): () => void;
  /** What a source of the project says. The main process reads it once for every window; `force` reads it again now, if the last read was not a moment ago. */
  readOverviewSource<S extends SourceName>(projectId: string, source: S, opts?: { force?: boolean }): Promise<SourceAnswer<SourceData[S]>>;
  /** These sources of a project changed, or with null of every project. Read again the ones on screen. */
  onOverviewSourceChanged(callback: (projectId: string | null, sources: SourceName[]) => void): () => void;
  /** The project came into view (again about once a minute while it stays there), or with false was left. */
  seeProject(projectId: string, inView: boolean): Promise<SeeProjectAnswer>;
  /** The remote chosen for each repository that has several, in every project. */
  getChosenRemotes(): Promise<ChosenRemote[] | { error: string }>;
  /** Keeps a choice, for every window and phone. `isOld`: one this window kept by itself before, which holds only where there is none. */
  setChosenRemote(choice: ChosenRemote, isOld?: boolean): Promise<ChooseRemoteAnswer>;
  /** Another remote was chosen for a repository, here or elsewhere. */
  onChosenRemoteChanged(callback: (projectId: string, service: ForgeName, path: string, remote: string) => void): () => void;
  /**
   * From a project's own window: when `tab` has a window of its own too, that one comes forward and is given the action, with
   * the sources of the widget it comes from, as soon as its page is there. False when it has none.
   */
  askTabWindow(tab: ProjectTabKey, action: TabWindowAction, sources: readonly SourceName[]): Promise<boolean>;
  /** Another window of the project asked for this, which is about the tab of this window. */
  onTabWindowAction(callback: (action: TabWindowAction, sources: SourceName[]) => void): () => void;
  /** A project's own window shows its project: what was asked of it while it was loading comes now. */
  tabWindowReady(): void;
  /** This page has an Overview that was composed and not saved, or no longer has one. */
  setOverviewUnsaved(unsaved: boolean): void;
  /** The window is closing, or the app quitting, with one: ask the user about it, and answer. */
  onOverviewCloseAsked(callback: () => void): () => void;
  /** At once that the user is being asked, then whether the page may go. */
  answerOverviewClose(answer: 'asking' | boolean): void;
}
