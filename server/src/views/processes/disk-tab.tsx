// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The disk of home and the projects: what takes its room, with the folders that open.
import type { ReactNode } from 'react';
import type { GraphUsage } from '@axiboard/shared/graph-groups';
import type { Disk, ProcessUsage } from '@axiboard/shared/process-usage';
import type { ProjectDiskUsage } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { launch } from './deps';
import { measureAgain } from './disk-actions';
import { diskHead, diskLines, measuredText, otherDiskLine } from './disk-lines';
import { DiskTable } from './disk-table';
import { measureInterval, readGraphs, readProjectDisk } from './reads';
import type { OpenDiskTree } from './use-disk-tree';
import { useEvery } from '../../ui/every';

export interface DiskTabProps {
  readonly data: ProcessUsage;
  readonly tree: OpenDiskTree;
  readonly focused: boolean;
}

interface Sizes {
  readonly projects: ProjectDiskUsage | null;
  readonly projectsError: string | null;
  readonly graphs: GraphUsage | null;
}

/** What the projects and the code graphs take, where the computer says it, and the key that measures them again. */
function useSizes(tree: OpenDiskTree, focused: boolean): Sizes {
  const { link, dialogs } = useShell();
  const projects = useLoaded('processes:projects-disk', (from) => (from.has('get-project-disk-usage') ? readProjectDisk(from) : Promise.resolve(null)));
  const graphs = useLoaded('processes:graph-bytes', (from) => (from.has('get-graph-usage') ? readGraphs(from) : Promise.resolve(null)));
  useEvery(measureInterval(projects.data?.measuring), projects.reload);
  useEvery(measureInterval(graphs.data?.measuring), graphs.reload);
  const measure = (): void => {
    const work = Promise.all([tree.refresh(), measureAgain({ link, dialogs }, link.has('get-graph-usage'))]);
    launch(
      dialogs,
      work.then(() => {
        projects.reload();
        graphs.reload();
      }),
    );
  };
  useKeys(focused, [{ key: 'm', label: 'measure again', run: measure }]);
  return { projects: projects.data ?? null, projectsError: projects.error, graphs: graphs.data ?? null };
}

interface DiskHeadProps {
  readonly main: Disk;
  readonly others: readonly Disk[];
  readonly platform: string;
  readonly sizes: Sizes;
}

function DiskHead({ main, others, platform, sizes }: DiskHeadProps): ReactNode {
  const head = diskHead(main, platform);
  const measured = measuredText(sizes.projects, Date.now());
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={`${head.value}   ${head.percent} used`} tone="text" />
      <Message text={[head.free, head.warning].filter(Boolean).join(' · ')} tone={head.warning ? 'warning' : 'muted'} />
      {measured ? <Message text={measured} /> : null}
      {sizes.projectsError ? <Message text={`Error: ${sizes.projectsError}`} tone="danger" /> : null}
      {others.map((disk) => (
        <Message key={disk.mount} text={otherDiskLine(disk, platform)} />
      ))}
    </box>
  );
}

export function DiskTab({ data, tree, focused }: DiskTabProps): ReactNode {
  const sizes = useSizes(tree, focused);
  const [main, ...others] = data.disks ?? [];
  if (!main) return <Message text="The computer does not say how much of its disk is free." />;
  const lines = diskLines({ disk: main, platform: data.platform, projects: sizes.projects, graphBytes: sizes.graphs?.totalBytes ?? null, view: tree.view, lists: tree.lists });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <DiskHead main={main} others={others} platform={data.platform} sizes={sizes} />
      <DiskTable lines={lines} focused={focused} onToggle={tree.toggle} />
    </box>
  );
}
