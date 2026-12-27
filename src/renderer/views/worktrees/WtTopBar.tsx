// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The buttons above the Worktrees list, and the bar shown while rows are being ticked to remove them together.
import type { MouseEvent, ReactElement } from 'react';
import { SvgIcon } from './SvgIcon';
import { PICONS, WT_ICONS } from './worktrees-icons';
import { wtPickedRows } from './worktrees-pick';
import type { WtPickState } from './worktrees-pick';
import { wtBranchWord, wtIsHg } from './worktrees-vcs';

const REFRESH_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 17.9 17"/></svg>';

export interface WtTopActionsProps {
  projectId: string;
  /** Whether a repository is shown, so the buttons that work on one can be pressed. */
  hasRepos: boolean;
  picking: boolean;
  onNew: () => void;
  onMerged: (event: MouseEvent<HTMLButtonElement>) => void;
  onPrune: (event: MouseEvent<HTMLButtonElement>) => void;
  /** Start ticking rows, or leave it. */
  onSelect: () => void;
  onRefresh: () => void;
  onSettings: () => void;
}

export function WtTopActions({ projectId, hasRepos, picking, onNew, onMerged, onPrune, onSelect, onRefresh, onSettings }: Readonly<WtTopActionsProps>): ReactElement {
  return (
    <div className="wt-top-actions">
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" id="wt-new" disabled={!hasRepos} onClick={onNew}>
        <SvgIcon html={PICONS.plus(11)} />
        <span>New worktree</span>
      </button>
      <button type="button" className="ws-btn ws-btn--sm" id="wt-merged" disabled={!hasRepos} title={`Remove the worktrees whose ${wtBranchWord(projectId)} is already merged`} onClick={onMerged}>
        <SvgIcon html={WT_ICONS.merge(12)} />
        <span>Remove merged</span>
      </button>
      {wtIsHg(projectId) ? null : (
        <button type="button" className="ws-btn ws-btn--sm" id="wt-prune" disabled={!hasRepos} title="Drop git's records of worktrees whose folder is gone" onClick={onPrune}>
          <SvgIcon html={WT_ICONS.prune(12)} />
          <span>Prune</span>
        </button>
      )}
      <button type="button" className="ws-btn ws-btn--sm" id="wt-select" disabled={!hasRepos} aria-pressed={picking} title="Tick several worktrees to remove them together" onClick={onSelect}>
        <span>Select</span>
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="wt-refresh" title="Refresh" onClick={onRefresh}>
        <SvgIcon html={REFRESH_ICON} />
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="wt-settings" title="Worktree settings" onClick={onSettings}>
        <SvgIcon html={WT_ICONS.sliders(13)} />
      </button>
    </div>
  );
}

export interface WtSelectionBarProps {
  state: WtPickState;
  onAll: () => void;
  onClear: () => void;
  onRemove: () => void;
  onCancel: () => void;
}

export function WtSelectionBar({ state, onAll, onClear, onRemove, onCancel }: Readonly<WtSelectionBarProps>): ReactElement | null {
  if (!state.picked) return null;
  const count = wtPickedRows(state).length;
  return (
    <div className="wt-select-bar" role="toolbar" aria-label="Selected worktrees">
      <span className="wt-select-count">{`${count} selected`}</span>
      <button type="button" className="ws-btn ws-btn--sm" id="wt-pick-all" onClick={onAll}>
        Select all shown
      </button>
      <button type="button" className="ws-btn ws-btn--sm" id="wt-pick-none" disabled={!count} onClick={onClear}>
        Clear
      </button>
      <button type="button" className="ws-btn ws-btn--sm wt-danger" id="wt-pick-remove" disabled={!count} onClick={onRemove}>
        {count ? `Remove ${count}…` : 'Remove…'}
      </button>
      <button type="button" className="ws-btn ws-btn--sm" id="wt-pick-cancel" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
