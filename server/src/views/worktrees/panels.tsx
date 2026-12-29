// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opens over the Worktrees list: a new worktree, a removal, the changes of one, the merged ones, the settings.
import type { Session } from '@axiboard/shared/remote/dto';
import type { WorktreeListing } from '@axiboard/shared/remote/dto-git';
import { findWorktree } from '@axiboard/shared/worktree-list';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { ReactNode } from 'react';
import { ChangesPanel } from './changes-panel';
import { CreatePanel } from './create-panel';
import type { ListStore } from './list-state';
import { MergedPanel } from './merged-panel';
import type { Ops } from './ops';
import { RemovePanel } from './remove-panel';
import { SettingsPanel } from './settings-panel';

export interface PanelProps {
  readonly ops: Ops;
  readonly state: ListStore;
  readonly listing: WorktreeListing;
  readonly running: ReadonlyMap<string, readonly Session[]>;
  readonly projectId: string;
  readonly vcs: Vcs;
  readonly focused: boolean;
}

function RepoPanel({ kind, repo, ...props }: Readonly<PanelProps & { kind: 'create' | 'merged'; repo: string }>): ReactNode {
  const { ops, state, listing, running, projectId, vcs, focused } = props;
  const found = listing.repositories.find((one) => one.mainPath === repo);
  if (!found) return null;
  if (kind === 'create') return <CreatePanel ops={ops} repo={found} settings={listing.settings} projectId={projectId} vcs={vcs} focused={focused} onDone={state.close} />;
  return <MergedPanel ops={ops} repo={found} running={running} preRemoveCmd={listing.settings.preRemoveCmd} focused={focused} onDone={state.close} />;
}

function WorktreePanel({ kind, path, ...props }: Readonly<PanelProps & { kind: 'remove' | 'changes'; path: string }>): ReactNode {
  const { ops, state, listing, running, focused } = props;
  const found = findWorktree(listing.repositories, path);
  if (!found) return null;
  if (kind === 'changes') return <ChangesPanel ops={ops} wt={found.wt} focused={focused} onDone={state.close} />;
  return <RemovePanel ops={ops} repo={found.repo} wt={found.wt} running={running.get(found.wt.path) ?? []} preRemoveCmd={listing.settings.preRemoveCmd} focused={focused} onDone={state.close} />;
}

export function Panels(props: PanelProps): ReactNode {
  const { ops, state, listing, focused } = props;
  const panel = state.panel;
  if (panel.kind === 'create' || panel.kind === 'merged') return <RepoPanel {...props} kind={panel.kind} repo={panel.repo} />;
  if (panel.kind === 'remove' || panel.kind === 'changes') return <WorktreePanel {...props} kind={panel.kind} path={panel.path} />;
  const sample = listing.repositories.find((repo) => !repo.error) ?? null;
  return <SettingsPanel ops={ops} settings={listing.settings} sample={sample} focused={focused} onDone={state.close} />;
}
