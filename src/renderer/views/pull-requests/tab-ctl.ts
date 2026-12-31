// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Pull Requests tab's React tree is drawn from, and how a repaint of
// one region of it is asked for. The legacy view repainted by replacing the
// HTML of a region (the whole tab, the list, the notice, the Remote choice,
// one row, what is under a row), so its nodes were new each time. Here each
// region has a paint counter: `paint(channel)` bumps it and renders the tree
// at once (flushSync), and the region, whose content is keyed by its counter,
// makes new nodes exactly where the legacy view did. `touch(channel)` is a
// change the legacy view made in place (a label, a class, a row opening): the
// same nodes, drawn again.
//
// The controller holds what the legacy functions computed while they painted
// (the shell, the list's view), so the regions draw that and nothing else; and
// the `actions` the tab (tab.tsx) gives it: what a click does.
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { RepoSelection } from '../../ui/RepoTabs';
import type { RowLive, RowProps, ListDeps, SearchPart, StatusView } from './list';
import type { PrEntry, PrMerged, PrRepoData, PrTabState, PrView, Pr, Project, Repository } from './tab';

export type PickerSnap = { repos: Repository[]; selection: RepoSelection; colors: Record<string, string> } | null;

/** What the tab shows when it was painted as a whole. */
export type ShellSnap = { kind: 'empty' } | { kind: 'norepo'; repo: Repository; picker: PickerSnap } | { kind: 'tab'; picker: PickerSnap; summaryTitle: string; search: string };

/** What the list shows, as it was when the list was painted. */
export type ListSnap = { kind: 'loading' } | { kind: 'error'; repoPath: string; data: PrRepoData } | { kind: 'single'; repoPath: string; data: PrRepoData; view: PrView; now: Date; deps: ListDeps } | { kind: 'multi'; entries: PrEntry[]; merged: PrMerged; now: Date; deps: ListDeps };

/** What a click does: the tab's functions, given to the regions. */
export interface TabActions {
  refresh(): void;
  openFilter(button: HTMLElement): void;
  openPeople(button: HTMLElement): void;
  openPrompt(button: HTMLElement): void;
  openRemotes(button: HTMLElement): void;
  /** New pull request…: its dialog, for the first repository shown. */
  openNew(): void;
  pickRemote(repoPath: string, remote: string): void;
  pickOnly(repo: Repository): void;
  toggleRepo(repo: Repository): boolean;
  /** The search box's text, applied. */
  search(text: string): void;
  closeNotice(): void;
  pageMore(): void;
  pageRetry(repoIndex: number | null): void;
  retry(repoIndex: number | null): void;
  textsRetry(): void;
  rowLive(repoPath: string, pr: Pr): RowLive;
  /** The repository's data, as the tab keeps it. */
  dataOf(repoPath: string): PrRepoData;
  /** The Remote choice as it is now: a menu over several repositories, a combo for one. */
  remoteChoice(): { kind: 'multi'; entries: PrEntry[] } | { kind: 'single'; path: string; data: PrRepoData } | null;
}

export const itemKey = (repoPath: string, number: number): string => `${repoPath}\u0000${number}`;

export class PrTabCtl {
  project: Project;
  state: PrTabState;
  body: HTMLElement;
  actions!: TabActions;
  /** 'blank' before the tab is painted (and while it waits for repositories it already had), 'loading' while they are read the first time. */
  phase: 'blank' | 'loading' | 'shell' = 'blank';
  shell: ShellSnap | null = null;
  list: ListSnap | null = null;
  /** The search's line when texts came and only it is painted again (the list's own until then). */
  statusSnap: { view: StatusView; parts: SearchPart[] } | null = null;
  /** The summary line, as the legacy view last wrote it (at a full paint and at a repaint). */
  summary = '';
  /** The dialog on screen (a confirmation, Merge): drawn beside the tab, over the window. */
  dialog: { key: number; node: ReactNode } | null = null;
  /** The row a repaint of it asked for (what it is made of now); the list's own until then. */
  rowOverrides = new Map<string, RowProps>();
  private readonly versions = new Map<string, number>();
  private readonly subs = new Map<string, Set<() => void>>();
  private dialogSeq = 0;

  constructor(project: Project, state: PrTabState, body: HTMLElement) {
    this.project = project;
    this.state = state;
    this.body = body;
  }

  version(channel: string): number {
    return this.versions.get(channel) ?? 0;
  }

  subscribe(channel: string, listener: () => void): () => void {
    let set = this.subs.get(channel);
    if (!set) {
      set = new Set();
      this.subs.set(channel, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  private notify(channel: string): void {
    this.versions.set(channel, this.version(channel) + 1);
    const run = (): void => {
      for (const listener of [...(this.subs.get(channel) ?? [])]) listener();
    };
    flushSync(run);
  }

  /** The region makes new nodes. */
  paint(channel: string): void {
    this.notify(`paint:${channel}`);
  }

  /** The region is drawn again where it is. */
  touch(channel: string): void {
    this.notify(`touch:${channel}`);
  }

  showDialog(node: ReactNode): void {
    this.dialogSeq += 1;
    this.dialog = { key: this.dialogSeq, node };
    this.touch('dialog');
  }

  closeDialog(): void {
    if (!this.dialog) return;
    this.dialog = null;
    this.touch('dialog');
  }
}
