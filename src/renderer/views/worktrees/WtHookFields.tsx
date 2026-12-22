// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktree settings dialog's commands: the one to run after creating a worktree, whether it runs in an agent's too, and the one before removing.
import type { ReactElement } from 'react';
import { WtCheck } from './WtDialogParts';

export interface WtHookSettings {
  postCreateCmd?: string;
  postCreateForAgents?: boolean;
  preRemoveCmd?: string;
}

export function WtHookFields({ settings }: Readonly<{ settings: WtHookSettings }>): ReactElement {
  return (
    <>
      <label className="new-project-label">After creating, run</label>
      <input type="text" className="ws-input wt-field mono" id="wt-s-post" defaultValue={settings.postCreateCmd || ''} placeholder="npm install" spellCheck={false} autoComplete="off" />
      <WtCheck
        id="wt-s-post-agents" checked={settings.postCreateForAgents === true}
        label="Also run it in worktrees that agents create"
        help="It runs in the new session's terminal before Claude or Codex starts, outside their sandbox. Not for OpenCode, on Windows, or in shells other than bash, zsh and sh."
      />
      <label className="new-project-label">Before removing, run</label>
      <input type="text" className="ws-input wt-field mono" id="wt-s-pre" defaultValue={settings.preRemoveCmd || ''} placeholder="npm run teardown" spellCheck={false} autoComplete="off" />
      <div className="add-project-hint wt-hint">Both run in the worktree, in your login shell, with AXIBOARD_WORKTREE, AXIBOARD_MAIN_WORKTREE and AXIBOARD_BRANCH set. If the one before removing fails, the worktree stays.</div>
    </>
  );
}
