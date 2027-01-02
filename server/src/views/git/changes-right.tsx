// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The right side of the Changes view: the diff of the file under the cursor, its lines, its editor, the commit, or
// what there is to know of the repository.
import type { ReactNode } from 'react';
import { canEdit } from '@axiboard/shared/git-change-actions';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { Link } from '../../link/link';
import type { DiffViewProps } from '../../ui/diff-view';
import { useShell } from '../../ui/hooks';
import { CommentPane } from './comment-pane';
import type { OpenAt } from './comment-state';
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
  /** To the list of the comments of a repository. */
  readonly comments: (folder: string) => void;
}

type Under = NonNullable<ReturnType<typeof fileUnder>>;
/** A file of one side of what is not committed. */
type Sided = Under & { readonly side: 'staged' | 'unstaged' };

/** Whether the file of a change can be opened in the editor, by this computer. */
const editableIn = (link: Link, change: Parameters<typeof canEdit>[0]): boolean => canEdit(change) && link.has('read-project-git-edit-file');

type Commenting = Extract<ChangesStore['panel'], { kind: 'comment' }>;

/** The lines of a file, with the comments on them. */
function Comments({ props: { id, state, focused, comments }, file, panel }: Readonly<{ props: RightProps; file: Sided; panel: Commenting }>): ReactNode {
  const { folder, change, side } = file;
  const diff = (): void => state.set({ panel: { kind: 'diff' } });
  const all = (): void => comments(folder);
  return <CommentPane key={`${folder}\n${change.path}\n${side}`} at={{ id, repo: folder }} path={change.path} from={change.oldPath ?? undefined} where={side} open={panel.open} focused={focused} onBack={diff} onList={state.back} onComments={all} />;
}

/** What stands beside a changed file: its comments, its lines to stage or to comment, else its diff. */
function FilePane({ props, file, done }: Readonly<{ props: RightProps; file: Under; done: (did: boolean) => void }>): ReactNode {
  const { id, state, focused, onFile, changed } = props;
  const { link } = useShell();
  const { panel } = state;
  const { side, folder, change } = file;
  const asked = { id, folder, path: change.path };
  if (side && panel.kind === 'comment') return <Comments props={props} file={{ ...file, side }} panel={panel} />;
  if (side && panel.kind === 'lines') {
    const comment = (open: OpenAt): void => state.set({ panel: { kind: 'comment', key: file.row.key, open } });
    return <LinesPane key={`${folder}\n${change.path}\n${side}`} file={{ ...asked, side }} focused={focused} onDone={done} onChanged={changed} onComment={comment} />;
  }
  const edit = (line: number): void => state.set({ panel: { kind: 'edit', row: file.row, line }, side: 'right' });
  const editable = editableIn(link, change);
  return <DiffPane key={`${folder}\n${change.path}\n${side}`} file={{ ...asked, side }} change={change} focused={focused} onFile={onFile} onEdit={editable ? edit : null} />;
}

export function ChangesRight(props: RightProps): ReactNode {
  const { id, vcs, repos, row, state, focused, changed } = props;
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
  if (panel.kind === 'edit') return <EditPanel key={`${id}\n${file.folder}\n${file.change.path}`} id={id} folder={file.folder} change={file.change} vcs={vcs} focused={focused} line={panel.line} onDone={done} onSaved={changed} />;
  return <FilePane props={props} file={file} done={done} />;
}
