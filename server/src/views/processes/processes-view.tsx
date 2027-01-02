// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager: what runs and how much memory it takes, the disk, and the code graphs.
import { useState, type ReactNode } from 'react';
import { refreshInterval, type ProcessUsage } from '@axiboard/shared/process-usage';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { State, Tabs, type Tab } from '../../ui/kit';
import { DiskTab } from './disk-tab';
import { GraphsTab } from './graphs-tab';
import type { Mark, Marks } from './marks';
import { readUsage } from './reads';
import { TasksTab } from './tasks-tab';
import { useDiskTree, type OpenDiskTree } from './use-disk-tree';
import { useEvery } from '../../ui/every';
import { useMarks } from './use-marks';

const TABS: readonly Tab[] = [
  { id: 'tasks', title: 'Tasks' },
  { id: 'disk', title: 'Disk' },
  { id: 'graphs', title: 'Code graphs' },
];

interface BodyProps {
  readonly tab: string;
  readonly data: ProcessUsage;
  readonly marks: Marks;
  readonly mark: Mark;
  readonly tree: OpenDiskTree;
  readonly focused: boolean;
  readonly failed: boolean;
  readonly reload: () => void;
}

function Body({ tab, data, marks, mark, tree, focused, failed, reload }: BodyProps): ReactNode {
  if (tab === 'disk') return <DiskTab data={data} tree={tree} focused={focused} />;
  if (tab === 'graphs') return <GraphsTab platform={data.platform} marks={marks} mark={mark} focused={focused} />;
  return <TasksTab data={data} marks={marks} mark={mark} focused={focused} failed={failed} reload={reload} />;
}

export function ProcessesView({ target, focused }: ViewProps): ReactNode {
  const { link } = useShell();
  const [tab, setTab] = useState(target.focusOn?.['tab'] ?? 'tasks');
  const usage = useLoaded('processes:usage', readUsage, ['process-exited']);
  useEvery(refreshInterval(usage.data?.platform), usage.reload);
  const { marks, mark } = useMarks();
  const tree = useDiskTree(usage.data?.disks?.[0]?.mount ?? null);
  const tabs = link.has('get-graph-usage') ? TABS : TABS.filter(({ id }) => id !== 'graphs');
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={tabs} active={tab} onChange={setTab} focused={focused} />
      <State of={usage}>{(data) => <Body tab={tab} data={data} marks={marks} mark={mark} tree={tree} focused={focused} failed={usage.error !== null} reload={usage.reload} />}</State>
    </box>
  );
}
