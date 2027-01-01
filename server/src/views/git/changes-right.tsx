// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The right side of the Changes view: the diff of the file under the cursor, its lines, its editor, the commit, or
// what there is to know of the repository.
import type { ReactNode } from 'react';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { DiffViewProps } from '../../ui/diff-view';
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
  /** To another file of the list, from the diff. */
  readonly onFile: DiffViewProps['onFile'];
  /** Something changed the working tree. */
  readonly changed: () => void;
}

export function ChangesRight({ id, vcs, repos, row, state, focused, onFile, changed }: RightProps): ReactNode {
  const { panel } = state;
  const done = (did: boolean): void => {
    state.back();
    if (did) changed();
  };
  if (panel.kind === 'commit') {
    const repo = repos.find((one) => one.path === panel.folder);
    // Each repository has a panel of its own: what was written for one is never committed to another.
    if (repo) return <CommitPanel key={`${id}\n${repo.path}`} id={id} repo={repo} focused={focused} onDone={done} />;
  }
  // The editor stays on the file it was opened for, wherever the cursor goes.
  const file = fileUnder(panel.kind === 'edit' ? panel.row : row);
  if (!file) return row && <RepoSummary repo={row.repo} />;
  const asked = { id, folder: file.folder, path: file.change.path };
  if (panel.kind === 'edit') return <EditPanel key={`${id}\n${asked.folder}\n${asked.path}`} id={id} folder={file.folder} change={file.change} vcs={vcs} focused={focused} onDone={done} />;
  if (panel.kind === 'lines' && file.side) return <LinesPane file={{ ...asked, side: file.side }} focused={focused} onDone={done} />;
  return <DiffPane key={`${file.folder}\n${file.change.path}\n${file.side}`} file={{ ...asked, side: file.side }} focused={focused} onFile={onFile} />;
}
