// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff of one file from the commit the branch started from, uncommitted changes too, with no network: to read and to
// comment. Nothing of it is staged, discarded or edited.
import type { ReactNode } from 'react';
import type { Link } from '../../link/link';
import { DiffView, type DiffViewProps } from '../../ui/diff-view';
import { useLoaded } from '../../ui/hooks';
import { nameText } from '../../ui/plain-text';
import { Message, State } from '../../ui/state';
import type { BranchChange } from './branch-rows';
import type { ReadAt } from './comments-reads';
import { FileComments } from './file-comments';
import { useFolderChanges } from './repos';
import { useSlowLook } from './slow-look';

export interface BranchDiffProps {
  readonly at: ReadAt;
  /** The commit the files were listed from. */
  readonly base: string;
  readonly change: BranchChange;
  readonly focused: boolean;
  /** `f` and `shift+f`: to the diff of the next or previous file of the list. */
  readonly onFile: DiffViewProps['onFile'];
}

function useBranchDiff({ at, base, change }: BranchDiffProps) {
  const { path, oldPath } = change;
  const read = async (link: Link) => {
    const answer = await link.computer('get-branch-diff', at.id, at.repo, { base, path, ...(oldPath === undefined ? {} : { from: oldPath }) });
    if (answer.error) throw new Error(answer.error);
    return answer;
  };
  const loaded = useLoaded(`branch-diff:${at.id}\n${at.repo}\n${base}\n${path}`, read);
  useFolderChanges([at.repo], loaded.reload);
  useSlowLook(loaded, read);
  return loaded;
}

export function BranchDiff(props: BranchDiffProps): ReactNode {
  const { at, change, focused, onFile } = props;
  const { path, oldPath, status } = change;
  const loaded = useBranchDiff(props);
  const name = oldPath === undefined ? path : `${oldPath} → ${path}`;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${nameText(name)} · ${status === 'untracked' ? 'Untracked' : 'Branch'}`} />
      <FileComments at={at} path={path} from={oldPath} where="branch" />
      <State of={loaded}>
        {(data) => (
          <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
            {data.truncated ? <Message text="Too long to show in full" tone="warning" /> : null}
            <DiffView diff={data.diff ?? ''} path={path} focused={focused} onFile={onFile} />
          </box>
        )}
      </State>
    </box>
  );
}
