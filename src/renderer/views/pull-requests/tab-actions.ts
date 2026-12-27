// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a click does in the Pull Requests tab: its buttons and menus, the
// repository tabs, the footers, and each row. tab.tsx gives them out.
import { gitRepoSelectOnly, gitRepoToggle } from '../worktrees/repo-tabs';
import type { RowLive } from './list';
import { prWebTitle, prWebUrl } from './list-helpers';
import { prOpenNewPullRequest } from './new-pr';
import { prApi } from './pr-api';
import { prSaveRemote } from './saved-remote';
import type { PrTabCtl, TabActions } from './tab-ctl';
import { prConfirmDialog, prMergeDialog, type PrTarget } from './tab-dialogs';
import { host } from './tab-host';
import { prOpenFilterMenu, prOpenPeopleMenu, prOpenPromptMenu, prRemotesMenuItems } from './tab-menus';
import { prDetails, prPageItems, prRemoteOpts, prRepoData, prRepoState, prSelectedRepo, prShownRepos, type Pr, type PrEntry, type PrRepoData, type PrTabState, type Project } from './tab-model';
import { prEnsureLoaded, prLoad, prLoadMorePages, prLoadPage, prRefreshShown } from './tab-reading';
import { prMultiEntries } from './tab-views';

/** The preload's calls, which a test's page may lack. */
const bridge = (): Partial<Window['api']> | undefined => window.api;

/** The repository tabs changed what is shown: the tab is painted again, and what is new is read. */
function pickerChanged(ctl: PrTabCtl): void {
  ctl.state.notice = null;
  host().paint(ctl.project, ctl.state, ctl.body);
  prEnsureLoaded(ctl.project, ctl.state);
}

/** Another remote for a repository: its pull requests are read again from that one. */
export function prSetRemote(project: Project, state: PrTabState, repoPath: string, remote: string): void {
  const previous = state.repos.get(repoPath);
  const fresh = prRepoData(remote);
  fresh.remotes = previous ? previous.remotes : [];
  state.repos.set(repoPath, fresh);
  prSaveRemote(project.id, repoPath, remote);
  void prLoad(project, state, repoPath);
}

/** The buttons over the list, and their menus. */
function toolbarActions(ctl: PrTabCtl): Pick<TabActions, 'refresh' | 'openFilter' | 'openPeople' | 'openPrompt' | 'openRemotes' | 'openNew' | 'closeNotice'> {
  const project = (): Project => ctl.project;
  return {
    refresh: () => {
      void prRefreshShown(project(), ctl.state, { notice: true });
    },
    openFilter: (button) => prOpenFilterMenu(project(), ctl.state, ctl.body, button),
    openPeople: (button) => prOpenPeopleMenu(project(), ctl.state, ctl.body, button),
    openPrompt: (button) => prOpenPromptMenu(project(), ctl.state, button),
    openRemotes: (button) =>
      host().page.showContextMenu(
        prRemotesMenuItems(prMultiEntries(project(), ctl.state), (path, remote) => prSetRemote(project(), ctl.state, path, remote)),
        { anchor: button },
      ),
    openNew: () => prOpenNewPullRequest(project(), ctl.state, { prShownRepos, prRepoState, prApi, prRemoteOpts, prSetNotice: host().setNotice, prLoad }),
    closeNotice: () => host().setNotice(project(), ctl.state, null),
  };
}

/** The repository tabs and the search box. */
function pickerActions(ctl: PrTabCtl): Pick<TabActions, 'pickRemote' | 'pickOnly' | 'toggleRepo' | 'search'> {
  const project = (): Project => ctl.project;
  return {
    pickRemote: (path, remote) => prSetRemote(project(), ctl.state, path, remote),
    pickOnly: (repo) => {
      if (gitRepoSelectOnly(ctl.state, ctl.state.repositories || [], repo)) pickerChanged(ctl);
    },
    toggleRepo: (repo) => {
      if (!gitRepoToggle(ctl.state, ctl.state.repositories || [], repo)) return false;
      pickerChanged(ctl);
      return true;
    },
    search: (text) => {
      if (ctl.state.search === text) return;
      ctl.state.search = text;
      host().paintList(project(), ctl.state, ctl.body);
    },
  };
}

const entryOf = (ctl: PrTabCtl, index: number): PrEntry | undefined => (ctl.list?.kind === 'multi' ? ctl.list.entries.find((entry) => entry.index === index) : undefined);
const dataOf = (ctl: PrTabCtl, path: string): PrRepoData => prRepoState(ctl.project.id, ctl.state, path);

/** Retry of a page's footer: the only repository's (null), or the one of a row of the merged list. */
function retryPage(ctl: PrTabCtl, index: number | null): void {
  if (index === null) {
    const repo = prSelectedRepo(ctl.state);
    if (repo) void prLoadPage(ctl.project, ctl.state, repo.path, { more: dataOf(ctl, repo.path).page.loaded });
    return;
  }
  const entry = entryOf(ctl, index);
  if (entry) void prLoadPage(ctl.project, ctl.state, entry.path, { more: entry.data.page.loaded });
}

/** Try again on a repository that could not be read. */
function retryList(ctl: PrTabCtl, index: number | null): void {
  if (index === null) {
    const path = ctl.list?.kind === 'error' ? ctl.list.repoPath : prSelectedRepo(ctl.state)?.path;
    if (path) void prLoad(ctl.project, ctl.state, path);
    return;
  }
  const entry = entryOf(ctl, index);
  if (entry) void prLoad(ctl.project, ctl.state, entry.path);
}

/** Ask again for the texts the search could not read. */
function retryTexts(ctl: PrTabCtl): void {
  const shown = prShownRepos(ctl.state);
  if (!shown.length) return;
  for (const repo of shown) {
    const texts = dataOf(ctl, repo.path).texts;
    texts.failed.clear();
    texts.error = null;
  }
  host().paintList(ctl.project, ctl.state, ctl.body);
}

/** The pages' footer, and the retries. */
function pageActions(ctl: PrTabCtl): Pick<TabActions, 'pageMore' | 'pageRetry' | 'retry' | 'textsRetry'> {
  return {
    pageMore: () => {
      if (ctl.list?.kind === 'multi') {
        prLoadMorePages(ctl.project, ctl.state);
        return;
      }
      const repo = prSelectedRepo(ctl.state);
      if (repo) void prLoadPage(ctl.project, ctl.state, repo.path, { more: true });
    },
    pageRetry: (index) => retryPage(ctl, index),
    retry: (index) => retryList(ctl, index),
    textsRetry: () => retryTexts(ctl),
  };
}

/** What the Remote choice offers: the remotes of each repository shown, or of the only one. */
function remoteChoice(ctl: PrTabCtl): ReturnType<TabActions['remoteChoice']> {
  const shown = prShownRepos(ctl.state);
  if (shown.length > 1) return { kind: 'multi', entries: prMultiEntries(ctl.project, ctl.state) };
  const only = shown.at(0);
  return only ? { kind: 'single', path: only.path, data: dataOf(ctl, only.path) } : null;
}

/** What a click does in the tab (tab-ctl.ts TabActions): the functions of the view, for the project's current tab. */
export function makeActions(ctl: PrTabCtl): TabActions {
  return {
    ...toolbarActions(ctl),
    ...pickerActions(ctl),
    ...pageActions(ctl),
    rowLive: (repoPath, pr) => rowLiveFor(ctl, repoPath, pr),
    dataOf: (path) => dataOf(ctl, path),
    remoteChoice: () => remoteChoice(ctl),
  };
}

/** The pencil, the field, Save and Esc of a row's title edit. */
function titleLive(ctl: PrTabCtl, repoPath: string, pr: Pr): Pick<RowLive, 'editTitle' | 'titleInput' | 'saveTitle' | 'cancelTitle'> {
  const project = (): Project => ctl.project;
  const state = ctl.state;
  const data = (): PrRepoData => prRepoState(ctl.project.id, state, repoPath);
  const key = `title:${pr.number}`;
  return {
    editTitle: () => {
      data().titleEdit = { number: pr.number, busy: false, error: '' };
      data().drafts.set(key, pr.title ?? '');
      prFocusTitle(host().repaintItem(project(), state, repoPath, pr.number));
    },
    titleInput: (text) => {
      data().drafts.set(key, text);
    },
    saveTitle: () => {
      void prSaveTitle(project(), state, repoPath, pr);
    },
    cancelTitle: () => {
      data().titleEdit = null;
      data().drafts.delete(key);
      host().repaintItem(project(), state, repoPath, pr.number);
    },
  };
}

/** What one row does: its click, its tools, its "…", Merge and the title edit. */
export function rowLiveFor(ctl: PrTabCtl, repoPath: string, pr: Pr): RowLive {
  const project = (): Project => ctl.project;
  const state = ctl.state;
  const data = (): PrRepoData => prRepoState(ctl.project.id, state, repoPath);
  const url = prWebUrl(pr) ?? '';
  const target = (): PrTarget => ({ project: project(), state, repoPath, pr });
  return {
    toggle: () => {
      host().toggle(project(), state, repoPath, pr);
    },
    merge: () => {
      prMergeDialog(project(), state, repoPath, pr);
    },
    more: (anchor) =>
      host().page.showContextMenu(
        host().rowMenuItems(pr, data().open?.repo, {
          draft: () => prConfirmDialog(target(), 'draft'),
          ready: () => prConfirmDialog(target(), 'ready'),
          close: () => prConfirmDialog(target(), 'close'),
          reopen: () => prConfirmDialog(target(), 'reopen'),
          base: () => host().changeBase(project(), state, repoPath, pr),
        }),
        { anchor },
      ),
    copyUrl: () => {
      void bridge()?.writeClipboard?.(url);
    },
    openHere: () => host().page.openWebPagePanel({ url, title: prWebTitle(pr) }),
    openWindow: () => {
      void bridge()?.openWebWindow?.(url, prWebTitle(pr));
    },
    openBrowser: () => {
      void bridge()?.openExternal?.(url);
    },
    ...titleLive(ctl, repoPath, pr),
  };
}

export function prFocusTitle(item: HTMLElement | null): void {
  const input = item?.querySelector<HTMLInputElement>('.pr-title-input');
  if (!input || input.disabled) return;
  input.focus();
  input.select();
}

/** Why a title cannot be saved as `text`, or null when it can, or needs no saving. */
function titleRefusal(text: string, pr: Pr): string | null {
  if (!text) return 'A title cannot be empty.';
  return text !== pr.title && !pr.id ? 'Refresh the list, then try again.' : null;
}

/** GitHub took the title: the list's rows and the open conversation have it. */
function retitle(data: PrRepoData, pr: Pr, text: string): void {
  for (const item of [...(data.open?.items || []), ...(prPageItems(data) || [])]) if (item.number === pr.number) item.title = text;
  pr.title = text;
  const conversation = prDetails(data)?.get(pr.number)?.conversation;
  if (conversation?.pr) conversation.pr.title = text;
}

/** Save the title being edited: refused when empty, nothing when unchanged; GitHub's refusal stays beside the field. */
export async function prSaveTitle(project: Project, state: PrTabState, repoPath: string, pr: Pr): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  const key = `title:${pr.number}`;
  if (!data.titleEdit || data.titleEdit.number !== pr.number || data.titleEdit.busy) return;
  const text = String(data.drafts.get(key) ?? pr.title).trim();
  const fail = (error: string): void => {
    data.titleEdit = { number: pr.number, busy: false, error };
    prFocusTitle(host().repaintItem(project, state, repoPath, pr.number));
  };
  const close = (): void => {
    data.titleEdit = null;
    data.drafts.delete(key);
    host().repaintItem(project, state, repoPath, pr.number);
  };
  const refusal = titleRefusal(text, pr);
  if (refusal) {
    fail(refusal);
    return;
  }
  if (text === pr.title) {
    close();
    return;
  }
  data.titleEdit = { number: pr.number, busy: true, error: '' };
  host().repaintItem(project, state, repoPath, pr.number);
  const result = await prApi('editPullRequest', project.id, repoPath, prRemoteOpts(data, { kind: 'title', pullRequestId: pr.id, title: text }));
  if (state.repos.get(repoPath) !== data) return;
  if (!result.ok) {
    fail(result.error || 'GitHub did not take the title.');
    return;
  }
  retitle(data, pr, text);
  close();
  void prLoad(project, state, repoPath, { quiet: true });
}
