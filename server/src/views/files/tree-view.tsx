// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The explorer: the project folder and each attached folder, one tree at a time.
import { useState, type ReactNode } from 'react';
import { filesRoots, type FilesRoot } from '@axiboard/shared/files-tree';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, State, Tabs } from '../../ui/kit';
import { readProject } from './project';
import type { Clip } from './tree-commands';
import { treeRow } from './tree-data';
import { openRow, treeKeys, type TreeContext } from './tree-keys';
import { useTree } from './use-tree';

interface ExplorerProps {
  readonly root: string;
  readonly target: ViewTarget;
  readonly focused: boolean;
  readonly clip: Clip | null;
  readonly take: (clip: Clip) => void;
}

function Explorer({ root, target, focused, clip, take }: ExplorerProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const tree = useTree(root, focused, target.focusOn?.path);
  const context: TreeContext = { tree, explorer: { link, dialogs, root }, projectId: target.projectId ?? '', clip, take, go: navigation.open };
  useKeys(focused, treeKeys(context));
  return (
    <State of={tree.listing}>
      {() => (
        <List
          items={tree.rows}
          keyOf={(row) => row.entry.relativePath}
          row={(row) => treeRow(row, tree)}
          selected={tree.selected}
          onSelect={(row) => tree.select(row.entry.relativePath)}
          onOpen={(row) => openRow(context, row.entry.relativePath, row.entry.type === 'directory')}
          focused={focused}
          empty="This folder is empty."
          filterable
        />
      )}
    </State>
  );
}

function Roots({ roots, target, focused }: { roots: FilesRoot[]; target: ViewTarget; focused: boolean }): ReactNode {
  const [root, setRoot] = useState(target.folder ?? roots[0]?.path ?? '');
  // What was copied or cut stays when the user goes to another folder to paste it.
  const [clip, take] = useState<Clip | null>(null);
  const step = (by: number): void => {
    const at = roots.findIndex((one) => one.path === root);
    setRoot(roots[(at + by + roots.length) % roots.length]?.path ?? root);
  };
  useKeys(focused && roots.length > 1, [
    { key: '[', label: 'folder', run: () => step(-1) },
    { key: ']', label: 'folder', run: () => step(1) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {roots.length > 1 ? <Tabs tabs={roots.map((one) => ({ id: one.path, title: one.label }))} active={root} onChange={setRoot} /> : null}
      <Explorer key={root} root={root} target={target} focused={focused} clip={clip} take={take} />
    </box>
  );
}

export function FilesView({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const project = useLoaded(projectId, (link) => readProject(link, projectId), ['projects-changed']);
  return <State of={project}>{(data) => <Roots roots={filesRoots(data)} target={target} focused={focused} />}</State>;
}
