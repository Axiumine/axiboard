// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A whole file as it was at a revision ("View File at this Revision" on the desktop).
import type { ReactNode } from 'react';
import { CodeText } from '../../ui/code-text';
import { useLoaded } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { refused } from './failure';

export interface FileAtRevisionProps {
  readonly id: string;
  readonly folder: string;
  readonly revision: string;
  readonly path: string;
  readonly focused: boolean;
}

export function FileAtRevision({ id, folder, revision, path, focused }: FileAtRevisionProps): ReactNode {
  const loaded = useLoaded(`git-file:${id}\n${folder}\n${revision}\n${path}`, async (link) => refused(await link.request('get-git-graph-file-at-revision', id, folder, revision, path)).content ?? '');
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${path} at ${revision.slice(0, 8)}`} />
      <State of={loaded}>{(content) => <CodeText content={content} path={path} focused={focused} />}</State>
    </box>
  );
}
