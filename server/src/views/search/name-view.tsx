// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File: the files of all the project's folders, by name; before anything is typed, the ones added last. A path
// written out, as one copied from a message, is looked for on the computer.
import type { ReactNode } from 'react';
import { filesRoots } from '@axiboard/shared/files-tree';
import { matchFiles, type QuickOpenFile } from '@axiboard/shared/quick-open-match';
import type { Link } from '../../link/link';
import type { ViewProps } from '../../ui/contract';
import { messageOf, useEngineEvent, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { act, List, Message, State, TextField, useTheme } from '../../ui/kit';
import { isRecord } from '../../ui/record';
import { createKept } from '../files/kept';
import { readProject } from '../files/project';
import { projectOf } from '../../ui/target';

export interface Names {
  readonly all: QuickOpenFile[];
  /** The newest of the project folder. */
  readonly recent: QuickOpenFile[];
}

async function recentFiles(link: Link, projectId: string, folder: string): Promise<QuickOpenFile[]> {
  const answer: unknown = await link.request('list-recent-project-files', projectId).catch(() => null);
  const files = isRecord(answer) ? [answer.files].flat() : [];
  return files.filter(isRecord).map((file) => ({ folder, rel: String(file.relativePath) }));
}

export async function readNames(link: Link, projectId: string): Promise<Names> {
  const project = await readProject(link, projectId);
  const [folders, recent] = await Promise.all([
    link.computer(
      'list-project-file-names',
      filesRoots(project).map((root) => root.path),
    ),
    recentFiles(link, projectId, project.root),
  ]);
  return { all: folders.flatMap(({ folder, files }) => files.map((rel) => ({ folder, rel }))), recent };
}

/** Asks the computer which folder of a project has a path, and opens it there. */
function useOpenPath(projectId: string): (written: string) => Promise<void> {
  const { link, dialogs, navigation } = useShell();
  return async (written) => {
    try {
      const place = await act(link, 'locate-file', written);
      const view = place.type === 'directory' ? 'files.tree' : 'files.editor';
      navigation.open(view, { projectId, folder: place.root, focusOn: { path: place.relativePath } });
    } catch (error) {
      dialogs.notice(messageOf(error), 'error');
    }
  };
}

const useKeptQuery = createKept<string>();

function Finder({ names, projectId, focused }: Readonly<{ names: Names; projectId: string; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const theme = useTheme();
  const [query, keep] = useKeptQuery(projectId, () => '');
  const setQuery = (written: string): void => keep(() => written);
  const openPath = useOpenPath(projectId);
  const found = query ? matchFiles(names.all, query) : names.recent;
  const unknown = !!query && !found.length;
  const look = { key: 'return', label: 'look on the computer', run: () => void openPath(query) };
  useKeys(focused, [{ key: 'escape', label: 'close', run: () => navigation.close() }, ...(unknown ? [look] : [])]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <box flexDirection="row" flexShrink={0}>
        <text fg={theme.accent} flexShrink={0}>
          {'File '}
        </text>
        <TextField value={query} onChange={setQuery} focused={focused} placeholder="Type a part of its name, or a whole path" />
      </box>
      {!query && found.length ? <Message text="Added last" /> : null}
      <List items={found} keyOf={(file) => `${file.folder}/${file.rel}`} row={(file) => ({ title: file.rel.slice(file.rel.lastIndexOf('/') + 1), detail: file.rel })} onOpen={(file) => navigation.open('files.editor', { projectId, folder: file.folder, focusOn: { path: file.rel } })} focused={focused} />
      {unknown ? <Message text="No file matches. Enter looks for it on the computer." /> : null}
    </box>
  );
}

export function NameSearchView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const files = useLoaded(projectId, (link) => readNames(link, projectId));
  // Right after a start the engine may not have read the projects yet: it says so once it has. Once listed, the files are
  // not listed again for it, as in the desktop: projects change several times a minute while sessions run.
  useEngineEvent(({ event }) => {
    if (event === 'projects-changed' && !files.data) files.reload();
  });
  return <State of={files}>{(data) => <Finder names={data} projectId={projectId} focused={focused} />}</State>;
}
