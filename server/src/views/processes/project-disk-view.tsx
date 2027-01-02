// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much disk one project takes, with its attached folders, and the folders in them.
import type { ReactNode } from 'react';
import { formatDisk } from '@axiboard/shared/process-usage';
import type { ProjectDiskUsage } from '@axiboard/shared/remote/dto-actions';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { launch } from './deps';
import { measureAgain } from './disk-actions';
import { measuredText, projectLines } from './disk-lines';
import { DiskTable } from './disk-table';
import { measureInterval, readProjectDisk } from './reads';
import { useDiskTree, type OpenDiskTree } from './use-disk-tree';
import { useEvery } from '../../ui/every';

interface FoldersProps {
  readonly usage: ProjectDiskUsage;
  readonly projectId: string | undefined;
  readonly tree: OpenDiskTree;
  readonly focused: boolean;
}

const missing = (usage: ProjectDiskUsage): string => (usage.measuring ? 'Measuring the projects (their folder and attached folders)…' : 'This project has not been measured.');

function Folders({ usage, projectId, tree, focused }: FoldersProps): ReactNode {
  const project = usage.projects?.find((one) => one.id === projectId);
  if (!project) return <Message text={missing(usage)} />;
  // The server runs on the computer it measures.
  const { platform } = process;
  const measured = measuredText(usage, Date.now());
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${project.name}: ${formatDisk(project.bytes, platform)}`} tone="text" />
      {measured ? <Message text={measured} /> : null}
      <DiskTable lines={projectLines(project, { platform, view: tree.view, lists: tree.lists })} focused={focused} onToggle={tree.toggle} />
    </box>
  );
}

export function ProjectDiskView({ target, focused }: ViewProps): ReactNode {
  const { link, dialogs } = useShell();
  const usage = useLoaded('processes:project-disk', readProjectDisk);
  useEvery(measureInterval(usage.data?.measuring), usage.reload);
  const tree = useDiskTree(null);
  const measure = (): void => launch(dialogs, Promise.all([tree.refresh(), measureAgain({ link, dialogs }, false)]).then(usage.reload));
  useKeys(focused, [{ key: 'm', label: 'measure again', run: measure }]);
  return <State of={usage}>{(data) => <Folders usage={data} projectId={target.projectId} tree={tree} focused={focused} />}</State>;
}
