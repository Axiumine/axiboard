// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checked-out branch of each repository shown, with its Pull and its Push; and where the History's
// commands are drawn: at the end of the Git tab's row of views (git-workspace/GitWorkspaceParts.tsx),
// or in the History itself where there is no such row.
import { Fragment } from 'react';
import { maybe } from '../../../common/maybe';
import { Icon } from '../../ui/Icon';
import { usePainter } from '../../theme/react';
import { gitGraphHeadName, gitGraphHeadUpstream } from './head-view';
import { gitGraphBuildMenuCtx } from './menu-ctx';
import { gitGraphRunNetworkAction } from './network-actions';
import { pageDeps } from './page-deps';
import { gitGraphIcon } from './render';
import { useGgDraw, type GgDraw } from './root';
import { gitGraphShownRepos } from './state';
import type { GgHeadView, GgProject, GgRepo, GgState, GgView } from './types';
import { repoColorStyle } from './view-values';

/** The end of the row of views of the Git tab, where the History in `body` puts its commands; null without one. */
export function gitGraphCommandsHost(body: HTMLElement): HTMLElement | null {
  return body.parentElement?.querySelector<HTMLElement>(':scope > .git-workspace-subnav > .git-workspace-commands') ?? null;
}

/** The name a repository goes by in the tabs: its label, else its folder's name. */
export function gitGraphRepoDisplayName(repo: GgRepo): string {
  return pageDeps.gitRepoTabLabel(repo) || repo.path;
}

// Only asked while several repositories are shown, so there are repositories.
export const gitGraphRepoColorsOf = (project: GgProject, state: GgState): Record<string, string> => pageDeps.gitRepoColors(project, state.repositories);

export const gitGraphColorKey = (repo: GgRepo): string => repo.colorKey || repo.path;

/**
 * Where the toolbar shows the checked-out branch (HEAD) of the repository, so
 * it is in sight: one chip with one repository, one chip per repository shown
 * with several, each in that repository's color (the one of its Repository
 * column), with the repository's name as the tooltip.
 */
export function GitGraphHeadBranches({ project, state }: Readonly<{ project: GgProject; state: GgState }>) {
  const ctx = useGgDraw();
  const painter = usePainter();
  const shown = gitGraphShownRepos(state);
  const multi = shown.length > 1;
  const colors: Record<string, string> = multi ? gitGraphRepoColorsOf(project, state) : {};
  const chips = shown.map((repo) => headChip({ state, ctx, painter, multi, colors }, repo)).filter(Boolean);
  return chips.length ? (
    <div className="gg-head-branches" id="gg-head-branches">
      {chips}
    </div>
  ) : null;
}

/** What the chips of the checked-out branches are drawn from, the same for every repository. */
interface GgHeadChips {
  state: GgState;
  ctx: GgDraw | null;
  painter: ReturnType<typeof usePainter>;
  multi: boolean;
  colors: Record<string, string>;
}

/** The chip of one repository's checked-out branch, with its Pull and Push; nothing while the branch is not known. */
function headChip(chips: GgHeadChips, repo: GgRepo) {
  const { state, painter, multi, colors } = chips;
  const view: GgHeadView = multi ? maybe(state.slices)?.get(repo.path) || {} : state;
  const name = gitGraphHeadName(view, repo);
  if (!name) return null;
  const repoName = gitGraphRepoDisplayName(repo);
  const color = multi ? colors[gitGraphColorKey(repo)] : '';
  const style = color ? painter.style(repoColorStyle(color)) : undefined;
  const title = multi ? `${repoName}: ${name}` : `Checked out: ${name}`;
  return (
    <Fragment key={repo.path}>
      <span className="gg-head-branch" title={title} style={style}>
        <Icon svg={gitGraphIcon('branch', 12)} />
        <span>{name}</span>
      </span>
      {pullButton(chips, repo, view, repoName)}
      {pushButton(chips, repo, name, repoName)}
    </Fragment>
  );
}

/** Pull, beside the branch it pulls: `git pull` from its upstream, as in a terminal. Nothing for a branch with none. */
function pullButton({ state, ctx, multi }: GgHeadChips, repo: GgRepo, view: GgHeadView, repoName: string) {
  const tracking = gitGraphHeadUpstream(view);
  if (!tracking) return null;
  const where = multi ? ` (${repoName})` : '';
  const pullTitle = `Pull ${tracking.upstream} into ${tracking.branch}${where}`;
  const onPull = ctx ? () => gitGraphRunNetworkAction(ctx.project, ctx.state, ctx.body, { actionId: 'pullCurrentBranch', params: { expectedBranch: tracking.branch }, repoPath: repo.path }) : undefined;
  return (
    <button type="button" className="gg-toolbar-btn gg-head-pull" data-repo={repo.path} title={pullTitle} aria-label={pullTitle} disabled={!!state.progress} onClick={onPull}>
      <Icon svg={gitGraphIcon('pull', 13)} />
      <span>Pull</span>
    </button>
  );
}

/** The dialog of "Push Branch…", as the menu of the branch opens it. */
function openPushDialog(ctx: GgDraw, repo: GgRepo, name: string): void {
  const menu = gitGraphBuildMenuCtx(ctx, repo);
  const defaults = menu.dialogDefaults as Record<string, unknown> | undefined;
  const { projectId, folderPath, refresh, remotes, defaultRemoteName } = menu;
  void pageDeps.gitGraphShowPushBranchDialog({ projectId, folderPath, refresh, name, remotes, defaultRemote: defaultRemoteName, defaults: defaults?.pushBranch });
}

/** Push, after Pull: the checked-out branch, to a remote chosen in the dialog. Nothing without a remote. */
function pushButton({ state, ctx, multi }: GgHeadChips, repo: GgRepo, name: string, repoName: string) {
  const view: Partial<Pick<GgView, 'remotes' | 'headBranchName'>> = multi ? maybe(state.slices)?.get(repo.path) || {} : state;
  // A detached HEAD is named by its hash: there is no branch to push.
  if (!view.headBranchName || !maybe(view.remotes)?.length) return null;
  const where = multi ? ` (${repoName})` : '';
  const title = `Push ${name}…${where}`;
  const onPush = ctx ? () => openPushDialog(ctx, repo, name) : undefined;
  return (
    <button type="button" className="gg-toolbar-btn gg-head-push" data-repo={repo.path} title={title} aria-label={title} disabled={!!state.progress} onClick={onPush}>
      <Icon svg={gitGraphIcon('push', 13)} />
      <span>Push</span>
    </button>
  );
}
