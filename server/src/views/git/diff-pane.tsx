// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff of one changed file, of what is staged or of what is not.
import type { SideDiff } from '@axiboard/shared/remote/dto-git';
import type { ReactNode } from 'react';
import { DiffView, type DiffViewProps } from '../../ui/diff-view';
import { useLoaded, type Loaded } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { useFolderChanges } from './repos';

/** Which file: its repository, its path and which side of it ('staged', 'unstaged', or none for a file in conflict). */
export interface FileAsked {
  readonly id: string;
  readonly folder: string;
  readonly path: string;
  readonly side: 'staged' | 'unstaged' | null;
}

export function useSideDiff({ id, folder, path, side }: FileAsked): Loaded<SideDiff> {
  const loaded = useLoaded(`git-diff:${id}\n${folder}\n${path}\n${side}`, async (link) => {
    const answer = await link.request('get-project-git-diff', id, folder, path, side);
    if (answer.error) throw new Error(answer.error);
    return answer;
  });
  useFolderChanges([folder], loaded.reload);
  return loaded;
}

export interface DiffPaneProps {
  readonly file: FileAsked;
  readonly focused: boolean;
  /** `f` and `shift+f`: to the diff of the next or previous file of the list. */
  readonly onFile: DiffViewProps['onFile'];
}

export function DiffPane({ file, focused, onFile }: DiffPaneProps): ReactNode {
  const loaded = useSideDiff(file);
  return (
    <State of={loaded}>
      {(data) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          {data.truncated ? <Message text="This diff is cut short" tone="warning" /> : null}
          <DiffView diff={data.diff ?? ''} path={file.path} focused={focused} onFile={onFile} />
        </box>
      )}
    </State>
  );
}
