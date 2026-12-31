// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's list (legacy project-worktrees-view.js: wtListHtml,
// wtRowHtml, wtNoticeHtml): the same markup for the same inputs, tags, classes,
// attributes, text and order. Not wired yet: the legacy view still paints its
// own. The actions are data-act buttons as before; `onAction` hears their
// clicks (the legacy view binds the same buttons by data-act).
import { useContext } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import { SvgIcon } from './SvgIcon';
import { PICONS, WT_ICONS } from './worktrees-icons';
import { wtBadges, wtCanShowChanges, wtChangesButton, wtLabel, wtListModel, wtLiveTitle, wtOpenIcon, wtOpenLabel, wtPlural, wtRowPath, wtRowTitle, wtShortPath, wtStatus } from './worktrees-list';
import type { LiveSession, Worktree, WorktreeRepo, WorktreesProject, WorktreesState, WtEnv, WtListGroup, WtListRow, WtNotice } from './worktrees-list';
import { usePainter } from '../../theme/react';
import { wtIsHg } from './worktrees-vcs';
import { wtPickable, WtPickingContext } from './worktrees-pick';

/** The buttons of the list, by their data-act. */
export type WtAction = 'running' | 'session' | 'changes' | 'open' | 'more' | 'toggle' | 'repo-new' | 'repo-more' | 'attach-folder' | 'show-all' | 'dismiss';

/** What a click was on: the repository and, for a row, its worktree and running sessions. */
export interface WtTarget {
  repo?: WorktreeRepo | undefined;
  wt?: Worktree;
  live?: LiveSession[];
}

export type WtOnAction = (action: WtAction, target: WtTarget, event: MouseEvent<HTMLElement>) => void;

// --- Row pieces ---

export function Badges({ wt }: Readonly<{ wt: Worktree }>) {
  return (
    <>
      {wtBadges(wt).map((badge) => (
        <span key={badge.className + badge.text} className={badge.className} title={badge.title}>
          {badge.lockIcon ? <SvgIcon html={WT_ICONS.lock(9)} /> : null}
          {badge.text}
        </span>
      ))}
    </>
  );
}

/** "N running" as a button: it lists the sessions, and a click on one opens it. */
export function LiveButton({ live, onClick }: Readonly<{ live: readonly LiveSession[]; onClick?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined }>) {
  return (
    <button type="button" className="ws-badge wt-live wt-live-btn" data-act="running" aria-haspopup="menu" title={wtLiveTitle(live)} onClick={onClick}>
      {`${live.length} running`}
      <SvgIcon html={PICONS.chevronDown(9)} />
    </button>
  );
}

export function Status({ wt, live, order = 'default', onRunning }: Readonly<{ wt: Worktree; live?: readonly LiveSession[]; order?: string; onRunning?: (event: MouseEvent<HTMLButtonElement>) => void }>) {
  const status = wtStatus(wt, order);
  return (
    <>
      {status.state === 'changed' ? (
        <span className="wt-state changed" title="Uncommitted changes">
          Changes
        </span>
      ) : null}
      {status.state === 'clean' ? (
        <span className="wt-state clean" title="Nothing to commit">
          Clean
        </span>
      ) : null}
      {status.ahead ? (
        <span className="wt-sync" title={status.ahead.title}>
          {status.ahead.text}
        </span>
      ) : null}
      {status.behind ? (
        <span className="wt-sync" title={status.behind.title}>
          {status.behind.text}
        </span>
      ) : null}
      {status.time ? (
        <span className="wt-last" title={status.time.title}>
          {status.time.text}
        </span>
      ) : null}
      {live && live.length ? <LiveButton live={live} onClick={onRunning} /> : null}
    </>
  );
}

export interface WorktreeRowProps {
  wt: Worktree;
  /** The key the row carries as data-wt ('w0'...). */
  rowKey: string;
  live?: readonly LiveSession[];
  repo?: WorktreeRepo | null;
  order?: string;
  env?: WtEnv;
  onAction?: WtOnAction | undefined;
  onContextMenu?: ((target: WtTarget, event: MouseEvent<HTMLElement>) => void) | undefined;
}

/** The row's icon, or its box while rows are being ticked: none for one that is never removed. */
function RowIcon({ wt }: Readonly<{ wt: Worktree }>) {
  const picking = useContext(WtPickingContext);
  if (picking && wtPickable(wt)) {
    return (
      <span className="wt-row-icon">
        <input type="checkbox" className="wt-pick" aria-label={`Select ${wtLabel(wt)}`} checked={picking.picked.has(wt.path)} onChange={() => picking.toggle(wt.path)} />
      </span>
    );
  }
  return (
    <span className="wt-row-icon">
      <SvgIcon html={wt.isMain ? PICONS.folder(13) : PICONS.branch(13)} />
    </span>
  );
}

/** The buttons at the end of a row: those that need the folder only when it is there. */
function rowActions(wt: Worktree, env: WtEnv, act: (action: WtAction) => (event: MouseEvent<HTMLElement>) => void): ReactElement {
  const canShowChanges = wtCanShowChanges(wt, env.hasChangesApi);
  const changes = wtChangesButton(wt);
  return (
    <div className="wt-row-actions">
      {wt.exists ? (
        <>
          <button type="button" className="ws-btn ws-btn--sm" data-act="session" title="Start a session or a terminal in this worktree" onClick={act('session')}>
            <SvgIcon html={PICONS.plus(11)} />
            <span>Session</span>
            <SvgIcon html={PICONS.chevronDown(10)} />
          </button>
          {canShowChanges ? (
            <button type="button" className={changes.className} data-act="changes" title={changes.title} aria-label="Uncommitted files and unpushed commits" onClick={act('changes')}>
              <SvgIcon html={WT_ICONS.gitGraph(13)} />
            </button>
          ) : null}
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="open" title={wtOpenLabel(env.platform)} onClick={act('open')}>
            <SvgIcon html={wtOpenIcon(13)} />
          </button>
        </>
      ) : null}
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="more" title="More" onClick={act('more')}>
        <SvgIcon html={PICONS.dots(13)} />
      </button>
    </div>
  );
}

/** One worktree (legacy wtRowHtml). */
export function WorktreeRow({ wt, rowKey, live = [], repo = null, order = 'default', env = {}, onAction, onContextMenu }: Readonly<WorktreeRowProps>) {
  const target: WtTarget = { repo: repo ?? undefined, wt, live: [...live] };
  const act = (action: WtAction) => (event: MouseEvent<HTMLElement>) => onAction?.(action, target, event);
  return (
    <div
      className={`wt-row${wt.exists ? '' : ' missing'}${wt.isMain ? ' main' : ''}`}
      data-wt={rowKey}
      title={wtRowTitle(wt)}
      onContextMenu={
        onContextMenu
          ? (event) => {
              event.preventDefault();
              onContextMenu(target, event);
            }
          : undefined
      }
    >
      <RowIcon wt={wt} />
      <div className="wt-row-main">
        <div className="wt-row-line">
          <span className={`wt-row-label${wt.detached ? ' mono' : ''}`}>{wtLabel(wt)}</span>
          <Badges wt={wt} />
        </div>
        <div className="wt-row-path mono">{wtRowPath(wt, repo, env.homeDir)}</div>
      </div>
      <div className="wt-row-status">
        <Status wt={wt} live={live} order={order} onRunning={act('running')} />
      </div>
      {rowActions(wt, env, act)}
    </div>
  );
}

// --- Notice ---

/** The line above the list (legacy wtNoticeHtml): busy, info or an error, with its output when there is one. */
export function Notice({ notice, onDismiss }: Readonly<{ notice: WtNotice | null | undefined; onDismiss?: (event: MouseEvent<HTMLButtonElement>) => void }>) {
  if (!notice) return null;
  const busy = notice.kind === 'busy';
  return (
    <div className={`wt-notice wt-notice--${notice.kind}`} role="status">
      {busy ? <span className="git-loading-dot" /> : null}
      <span className="wt-notice-text">{notice.text}</span>
      {busy ? null : (
        <button type="button" className="wt-notice-close" title="Dismiss" aria-label="Dismiss" onClick={onDismiss}>
          <SvgIcon html={PICONS.x(10)} />
        </button>
      )}
      {notice.output ? (
        <details className="wt-notice-output">
          <summary>Output</summary>
          <pre className="mono">{notice.output}</pre>
        </details>
      ) : null}
    </div>
  );
}

// --- The list ---

function Group({ group, order, env, onAction, onContextMenu }: Readonly<{ group: WtListGroup; order: string; env: WtEnv; onAction?: WtOnAction | undefined; onContextMenu?: WorktreeRowProps['onContextMenu'] }>) {
  const painter = usePainter();
  const { repo, closed, color } = group;
  const target: WtTarget = { repo };
  const act = (action: WtAction) => (event: MouseEvent<HTMLElement>) => onAction?.(action, target, event);
  const style = color ? painter.style({ '--repo-color': color }) : undefined;
  return (
    <section className={`git-section wt-repo${color ? ' is-colored' : ''}`} data-repo={group.index} style={style}>
      <div className="git-section-heading wt-repo-head">
        <button type="button" className="wt-repo-toggle" data-act="toggle" aria-expanded={closed ? 'false' : 'true'} title={`${closed ? 'Show' : 'Hide'} its worktrees`} onClick={act('toggle')}>
          <SvgIcon html={closed ? PICONS.chevronRight(10) : PICONS.chevronDown(10)} />
          <span className="wt-repo-name">{repo.name}</span>
        </button>
        <span className="wt-repo-path mono" title={repo.mainPath}>
          {wtShortPath(repo.mainPath, env.homeDir)}
        </span>
        <span className="git-heading-right">
          <span className="git-section-meta">{wtPlural((repo.worktrees || []).length, 'worktree')}</span>
          {repo.error ? null : (
            <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="repo-new" title={`New worktree in ${repo.name}`} onClick={act('repo-new')}>
              <SvgIcon html={PICONS.plus(11)} />
            </button>
          )}
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="repo-more" title={`More for ${repo.name}`} onClick={act('repo-more')}>
            <SvgIcon html={PICONS.dots(13)} />
          </button>
        </span>
      </div>
      {closed ? null : <div className="wt-rows">{repo.error ? <div className="git-empty-row">{repo.error}</div> : group.rows.map((row: WtListRow) => <WorktreeRow key={row.key} wt={row.wt} rowKey={row.key} live={row.live} repo={repo} order={order} env={env} onAction={onAction} onContextMenu={onContextMenu} />)}</div>}
    </section>
  );
}

export interface WorktreesListProps {
  project: WorktreesProject | null | undefined;
  state: WorktreesState;
  /** The machine's side (home folder, platform, running sessions, colors); each defaults to what the page has now. */
  env?: WtEnv;
  onAction?: WtOnAction;
  onContextMenu?: WorktreeRowProps['onContextMenu'];
}

/** The list the tab paints under its toolbar (legacy wtListHtml(project, state)). */
export function WorktreesList({ project, state, env = {}, onAction, onContextMenu }: Readonly<WorktreesListProps>) {
  const model = wtListModel(project, state, env);
  if (model.kind === 'no-repositories') {
    return (
      <div className="git-empty-state">
        <div className="git-empty-title">No repositories in this project</div>
        <div>{`Attach a folder that is a ${wtIsHg(project?.id) ? 'Mercurial' : 'git'} repository, or holds some, to manage its worktrees here.`}</div>
        <button type="button" className="ws-btn ws-btn--sm" data-act="attach-folder" onClick={(event) => onAction?.('attach-folder', {}, event)}>
          <SvgIcon html={PICONS.plus(11)} />
          <span>Attach folder</span>
        </button>
      </div>
    );
  }
  if (model.kind === 'no-match') {
    return (
      <div className="git-empty-state">
        <div className="git-empty-title">{`Nothing matches “${model.query ?? ''}”`}</div>
      </div>
    );
  }
  if (model.kind === 'filter-empty') {
    const matching = model.query ? ` matching “${model.query}”` : '';
    return (
      <div className="git-empty-state">
        <div className="git-empty-title">{`${model.title}${matching}`}</div>
        <button type="button" className="ws-btn ws-btn--sm" data-act="show-all" onClick={(event) => onAction?.('show-all', {}, event)}>
          Show all worktrees
        </button>
      </div>
    );
  }
  return (
    <>
      {model.groups.map((group) => (
        <Group key={group.repo.id} group={group} order={model.order} env={env} onAction={onAction} onContextMenu={onContextMenu} />
      ))}
    </>
  );
}
