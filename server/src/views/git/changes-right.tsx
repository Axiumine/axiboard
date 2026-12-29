// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The right side of the Changes view: the diff of the file under the cursor, its lines, its editor, the commit, or
// what there is to know of the repository.
import type { ReactNode } from 'react';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { Vcs } from '@axiboard/shared/vcs-id';
import { CommitPanel } from './commit-panel';
import { DiffPane } from './diff-pane';
import { EditPanel } from './edit-panel';
import { LinesPane } from './lines-pane';
import { RepoSummary } from './repo-summary';
import { fileUnder, type ChangesStore } from './changes-state';
import type { ChangeRow } from './changes-rows';

export interface RightProps {
  readonly id: string;
  readonly vcs: Vcs;
  readonly repos: readonly Repository[];
  readonly row: ChangeRow | undefined;
  readonly state: ChangesStore;
  readonly focused: boolean;
  /** Something changed the working tree. */
  readonly changed: () => void;
}

export function ChangesRight({ id, vcs, repos, row, state, focused, changed }: RightProps): ReactNode {
  const file = fileUnder(row);
  const panel = state.panel;
  const done = (did: boolean): void => {
    state.back();
    if (did) changed();
  };
  if (panel.kind === 'commit') {
    const repo = repos.find((one) => one.path === panel.folder);
    if (repo) return <CommitPanel id={id} repo={repo} focused={focused} onDone={done} />;
  }
  if (file && panel.kind === 'lines' && file.side) return <LinesPane file={{ id, folder: file.folder, path: file.change.path, side: file.side }} focused={focused} onDone={done} />;
  if (file && panel.kind === 'edit') return <EditPanel id={id} folder={file.folder} change={file.change} vcs={vcs} focused={focused} onDone={done} />;
  if (file) return <DiffPane key={`${file.folder}\n${file.change.path}\n${file.side}`} file={{ id, folder: file.folder, path: file.change.path, side: file.side }} view={state.split ? 'split' : 'unified'} focused={focused} />;
  return row ? <RepoSummary repo={row.repo} /> : null;
}
