// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of a project as tabs: a view of files works in one of them at a time, `[` and `]` change it.
import type { ReactNode } from 'react';
import { filesRoots } from '@axiboard/shared/files-tree';
import type { ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded } from '../../ui/hooks';
import { State, Tabs } from '../../ui/kit';
import { folderOf, projectOf } from '../../ui/target';
import { createKept } from './kept';
import { readProject } from './project';

interface FoldersProps {
  readonly target: ViewTarget;
  readonly focused: boolean;
  /** What the view draws of one folder. It is drawn anew for another one. */
  readonly children: (root: string) => ReactNode;
}

const useKeptRoot = createKept<string>();

function Switcher({ roots, target, focused, children }: FoldersProps & { readonly roots: ReturnType<typeof filesRoots> }): ReactNode {
  const first = String(roots[0]?.path);
  // "Find in Folder…" is of the folder it was asked in, whatever was last looked at from there.
  const [kept, keep] = useKeptRoot([projectOf(target), folderOf(target), target.focusOn?.['within']].join('\n'), () => target.folder ?? first);
  // A folder detached meanwhile is not listed any more.
  const root = roots.some((one) => one.path === kept) ? kept : first;
  const setRoot = (path: string): void => keep(() => path);
  const step = (by: number): void => {
    const at = roots.findIndex((one) => one.path === root);
    setRoot(String(roots[(at + by + roots.length) % roots.length]?.path));
  };
  useKeys(focused && roots.length > 1, [
    { key: '[', label: 'folder', run: () => step(-1) },
    { key: ']', label: 'folder', run: () => step(1) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {roots.length > 1 ? <Tabs tabs={roots.map((one) => ({ id: one.path, title: one.label }))} active={root} onChange={setRoot} /> : null}
      <box key={root} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        {children(root)}
      </box>
    </box>
  );
}

export function Folders(props: FoldersProps): ReactNode {
  const projectId = projectOf(props.target);
  const project = useLoaded(projectId, (link) => readProject(link, projectId), ['projects-changed']);
  return <State of={project}>{(data) => <Switcher roots={filesRoots(data)} {...props} />}</State>;
}
