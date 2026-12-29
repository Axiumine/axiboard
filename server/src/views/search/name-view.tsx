// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File: the files of all the project's folders, by name.
import { useState, type ReactNode } from 'react';
import { filesRoots } from '@axiboard/shared/files-tree';
import { matchFiles, type QuickOpenFile } from '@axiboard/shared/quick-open-match';
import type { Link } from '../../link/link';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State, TextField, useTheme } from '../../ui/kit';
import { readProject } from '../files/project';

export async function readNames(link: Link, projectId: string): Promise<QuickOpenFile[]> {
  const project = await readProject(link, projectId);
  const folders = await link.computer(
    'list-project-file-names',
    filesRoots(project).map((root) => root.path),
  );
  return folders.flatMap(({ folder, files }) => files.map((rel) => ({ folder, rel })));
}

function Finder({ files, projectId, focused }: Readonly<{ files: QuickOpenFile[]; projectId: string; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const theme = useTheme();
  const [query, setQuery] = useState('');
  useKeys(focused, [{ key: 'escape', label: 'close', run: () => navigation.close() }]);
  const found = matchFiles(files, query);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <box flexDirection="row" flexShrink={0}>
        <text fg={theme.accent} flexShrink={0}>
          {'File '}
        </text>
        <TextField value={query} onChange={setQuery} focused={focused} placeholder="Type a part of its name" />
      </box>
      <List items={found} keyOf={(file) => `${file.folder}/${file.rel}`} row={(file) => ({ title: file.rel.slice(file.rel.lastIndexOf('/') + 1), detail: file.rel })} onOpen={(file) => navigation.open('files.editor', { projectId, folder: file.folder, focusOn: { path: file.rel } })} focused={focused} />
      {query && !found.length ? <Message text="No file matches." /> : null}
    </box>
  );
}

export function NameSearchView({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const files = useLoaded(projectId, (link) => readNames(link, projectId));
  return (
    <State of={files} isEmpty={() => false}>
      {(data) => <Finder files={data} projectId={projectId} focused={focused} />}
    </State>
  );
}
