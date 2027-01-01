// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph of a project (the phone's Node Knowledge tab): a row of views over the graph of one of its folders.
import { useState, type ReactNode } from 'react';
import { VIEWS } from '@axiboard/shared/knowledge-model';
import { folderLabel } from '@axiboard/shared/knowledge-view';
import type { KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { Tabs, type Tab } from '../../ui/tabs';
import { readStatus } from './data';
import { gateOf, shownFolder } from './gate';
import { GateScreen } from './gate-screen';
import { AdrTab } from './tab-adr';
import { CompareTab } from './tab-compare';
import { CoverageTab } from './tab-coverage';
import { HubsTab } from './tab-hubs';
import { ImpactTab } from './tab-impact';
import { OverviewTab } from './tab-overview';
import type { TabProps } from './tab-props';
import { QueryTab } from './tab-query';
import { SearchTab } from './tab-search';
import { SettingsTab } from './tab-settings';
import { TraceTab } from './tab-trace';
import { useRun } from './use-actions';
import { projectOf } from '../../ui/target';

const BODIES: Readonly<Record<string, (props: TabProps) => ReactNode>> = {
  overview: OverviewTab,
  search: SearchTab,
  trace: TraceTab,
  impact: ImpactTab,
  query: QueryTab,
  adr: AdrTab,
  coverage: CoverageTab,
  compare: CompareTab,
  hubs: HubsTab,
  settings: SettingsTab,
};

/** The shared list of views without the desktop's Lens, and the most called functions before the settings. */
const TABS: readonly Tab[] = [...VIEWS.filter((v) => !v.desktopOnly && v.id !== 'settings').map((v) => ({ id: v.id, title: v.label })), { id: 'hubs', title: 'Most called' }, { id: 'settings', title: 'Settings' }];

interface BodyProps {
  readonly status: KnowledgeStatus;
  readonly tab: string;
  readonly projectId: string;
  readonly focused: boolean;
  readonly picked: string | undefined;
  readonly pick: (folder: string) => void;
  readonly reload: () => void;
  readonly asked: TabProps['asked'];
}

function useFolderPick({ status, focused, pick }: BodyProps): void {
  const { dialogs } = useShell();
  const run = useRun();
  const choose = (): void =>
    run(async () => {
      const choices = status.folders.map((f) => ({ id: f.path, title: folderLabel(f), detail: f.indexed ? f.path : `${f.path} · not indexed` }));
      const picked = await dialogs.pick({ title: 'Folder', choices });
      if (picked !== null) pick(picked);
    });
  useKeys(focused && status.folders.length > 1, [{ key: 'f', label: 'folder', run: choose }]);
}

function Body(props: BodyProps): ReactNode {
  const { status, tab, picked, ...rest } = props;
  useFolderPick(props);
  const gate = gateOf(status, picked, tab === 'settings');
  const folder = shownFolder(status, picked);
  const Chosen = BODIES[tab] ?? OverviewTab;
  return (
    <>
      {folder && status.folders.length > 1 ? <Message text={`Folder: ${folderLabel(folder)}${folder.indexed ? '' : ' (not indexed)'}`} tone="accent" /> : null}
      {status.error ? <Message text={status.error} tone="danger" /> : null}
      {gate.kind === 'ready' ? <Chosen key={`${tab}:${gate.folder.path}`} {...rest} status={status} folder={gate.folder} /> : <GateScreen gate={gate} {...rest} status={status} />}
    </>
  );
}

export function GraphView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const status = useLoaded(`knowledge:${projectId}`, (link) => readStatus(link, projectId), ['knowledge-changed']);
  const [tab, setTab] = useState(target.focusOn?.tab ?? 'overview');
  const [picked, setPicked] = useState(target.folder);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      <Tabs tabs={TABS} active={tab} onChange={setTab} focused={focused} />
      <State of={status}>{(data) => <Body status={data} tab={tab} projectId={projectId} focused={focused} picked={picked} pick={setPicked} reload={status.reload} asked={target.focusOn} />}</State>
    </box>
  );
}
