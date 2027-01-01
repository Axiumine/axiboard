// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The explorer: the project folder and each attached folder, one tree at a time.
import { useContext, useState, type ReactNode } from 'react';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useCommands } from '../../ui/command-registry';
import { titleOf } from '../../ui/commands';
import { useKeys, useShell } from '../../ui/hooks';
import { List, State } from '../../ui/kit';
import { Folders } from './folders';
import type { Clip } from './tree-commands';
import { useCopy } from '../../ui/clipboard';
import { PreferencesContext } from '../../ui/preferences';
import { openMenu, type TreeContext } from './tree-menu';
import { treeRow } from './tree-data';
import { newFile, openRow, treeKeys } from './tree-keys';
import { useTree } from './use-tree';
import { projectOf } from '../../ui/target';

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
  const preferences = useContext(PreferencesContext);
  const copy = useCopy();
  const reach = { link, dialogs, navigation, preferences };
  const context: TreeContext = { tree, explorer: { link, dialogs, root, preferences }, projectId: projectOf(target), clip, take, go: (viewId, at) => navigation.open(viewId, at), reach, copy };
  useKeys(focused, treeKeys(context));
  // "New" on the Files tab makes a file, as the desktop's does.
  useCommands(focused ? [{ id: 'new', label: titleOf('new'), group: 'Files', run: () => newFile(context) }] : []);
  return (
    <State of={tree.listing}>
      {() => (
        <List
          items={tree.rows}
          keyOf={(row) => row.entry.relativePath}
          row={(row) => treeRow(row, tree)}
          selected={tree.selected}
          onSelect={(row) => tree.select(row.entry.relativePath)}
          onOpen={(row) => openRow(context, row.entry)}
          onMenu={(row) => void openMenu(context, row.entry)}
          focused={focused}
          empty="This folder is empty."
          filterable
        />
      )}
    </State>
  );
}

export function FilesView({ target, focused }: ViewProps): ReactNode {
  // What was copied or cut stays when the user goes to another folder to paste it.
  const [clip, take] = useState<Clip | null>(null);
  return (
    <Folders target={target} focused={focused}>
      {(root) => <Explorer root={root} target={target} focused={focused} clip={clip} take={take} />}
    </Folders>
  );
}
