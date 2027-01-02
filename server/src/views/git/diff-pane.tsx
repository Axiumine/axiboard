// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff of one changed file, of what is staged or of what is not, under its name and its side. A file in conflict
// shows its working tree against both sides, and a folder listed as one entry has no diff.
import { diffSideLabel } from '@axiboard/shared/git-diff-note';
import { isFolderEntry } from '@axiboard/shared/git-tree';
import type { Change, SideDiff } from '@axiboard/shared/remote/dto-git';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import type { ReactNode } from 'react';
import type { Link } from '../../link/link';
import { DiffView, type DiffViewProps } from '../../ui/diff-view';
import { useLoaded, type Loaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message, State } from '../../ui/state';
import { useDiffFileKeys } from '../files/diff-keys';
import { FileComments } from './file-comments';
import { useFolderChanges } from './repos';
import { useSlowLook } from './slow-look';

/** Which file: its repository, its path and which side of it ('staged', 'unstaged', or none for a file in conflict). */
export interface FileAsked {
  readonly id: string;
  readonly folder: string;
  readonly path: string;
  readonly side: 'staged' | 'unstaged' | null;
}

export function useSideDiff({ id, folder, path, side }: FileAsked): Loaded<SideDiff> {
  const read = async (link: Link): Promise<SideDiff> => {
    const answer = await link.request('get-project-git-diff', id, folder, path, side);
    if (answer.error) throw new Error(answer.error);
    return answer;
  };
  const loaded = useLoaded(`git-diff:${id}\n${folder}\n${path}\n${side}`, read);
  useFolderChanges([folder], loaded.reload);
  useSlowLook(loaded, read);
  return loaded;
}

export interface DiffPaneProps {
  readonly file: FileAsked;
  readonly change: Change;
  readonly focused: boolean;
  /** `f` and `shift+f`: to the diff of the next or previous file of the list. */
  readonly onFile: DiffViewProps['onFile'];
  /** Edits the file from the line in front; null for one that cannot be edited, which is then opened. */
  readonly onEdit: ((line: number) => void) | null;
}

function Shown({ file, change, focused, onFile, onEdit }: DiffPaneProps): ReactNode {
  // A conflict has no staged side: its diff is the working tree's, as the desktop shows it.
  const loaded = useSideDiff({ ...file, side: file.side ?? 'unstaged' });
  const keys = useDiffFileKeys({ folder: file.folder, projectId: splitVcsId(file.id).projectId, edit: onEdit });
  return (
    <State of={loaded}>
      {(data) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          {data.truncated ? <Message text="This diff is cut short" tone="warning" /> : null}
          {file.side ? <FileComments at={{ id: file.id, repo: file.folder }} path={file.path} from={change.oldPath ?? undefined} where={file.side} /> : null}
          <DiffView diff={data.diff ?? ''} path={file.path} focused={focused} onFile={onFile} keys={keys} />
        </box>
      )}
    </State>
  );
}

export function DiffPane(props: DiffPaneProps): ReactNode {
  const { file, change } = props;
  const name = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${plainText(name)} · ${diffSideLabel(file.side ?? 'merge', change)}`} />
      {isFolderEntry(file.path) ? <Message text="A folder, listed as one entry: there is no diff of it." /> : <Shown {...props} />}
    </box>
  );
}
