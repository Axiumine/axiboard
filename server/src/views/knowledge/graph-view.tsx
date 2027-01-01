// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph of a project (the desktop's Node Knowledge tab): a row of views over the graph of one of its folders.
// The tab and the folder stay as they were left. Another view opens it with `focusOn`: { tab: 'impact', against, ref },
// { tab: 'search', files } for the symbols of a file, { tab: 'trace', name, label }.
import { useEffect, type ReactNode } from 'react';
import { indexSummary, jobActive, jobText, VIEWS } from '@axiboard/shared/knowledge-model';
import { folderLabel } from '@axiboard/shared/knowledge-view';
import { graphSize } from '@axiboard/shared/knowledge-words';
import { baseName } from '@axiboard/shared/overview/paths';
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message, State } from '../../ui/state';
import { Tabs, type Tab } from '../../ui/tabs';
import { createKept } from '../files/kept';
import { indexFolder } from './actions';
import { readStatus } from './data';
import { gateOf, shownFolder } from './gate';
import { GateScreen } from './gate-screen';
import { AdrTab } from './tab-adr';
import { CompareTab } from './tab-compare';
import { CoverageTab } from './tab-coverage';
import { HubsTab } from './tab-hubs';
import { ImpactTab } from './tab-impact';
import { LensTab } from './tab-lens';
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
  lens: LensTab,
  hubs: HubsTab,
  settings: SettingsTab,
};

/** The shared list of views, and the most called functions before the settings. */
const TABS: readonly Tab[] = [...VIEWS.filter((v) => v.id !== 'settings').map((v) => ({ id: v.id, title: v.label })), { id: 'hubs', title: 'Most called' }, { id: 'settings', title: 'Settings' }];

/** These show for a folder with no graph too. */
const ANY_FOLDER: ReadonlySet<string> = new Set(['settings', 'lens']);

interface Shown {
  readonly tab: string;
  /** The folder picked with f. */
  readonly picked: string | undefined;
  /** What the view was last opened with, and whether its folder still counts. */
  readonly folder: string | undefined;
  readonly focusOn: ViewTarget['focusOn'];
  readonly asked: boolean;
}

const useKeptShown = createKept<Shown>();
const NOTHING: Shown = { tab: 'overview', picked: undefined, folder: undefined, focusOn: undefined, asked: false };

/** What was left, unless the view was opened with something else since. */
function shownNow(kept: Shown, { folder, focusOn }: ViewTarget): Shown {
  if (kept.folder === folder && kept.focusOn === focusOn) return kept;
  return { tab: focusOn?.['tab'] ?? kept.tab, picked: kept.picked, folder, focusOn, asked: true };
}

/**
 * The folder another view asks for; else the one picked. The shell names a project's own folder for every view of a
 * project: that one is not an ask, as the tab opens on the code.
 */
function pickedFolder(status: KnowledgeStatus, { asked, folder, focusOn, picked }: Shown): string | undefined {
  const wanted = asked ? status.folders.find((f) => f.path === folder && (focusOn || f.mode !== 'project')) : undefined;
  return wanted?.path ?? picked;
}

interface BodyProps {
  readonly status: KnowledgeStatus;
  readonly shown: Shown;
  readonly projectId: string;
  readonly focused: boolean;
  readonly pick: (folder: string) => void;
  readonly reload: () => void;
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

/**
 * The folder the view was opened on, when the project does not have it: nothing of it is then asked of another one.
 * Empty for any other.
 */
function foreignFolder(status: KnowledgeStatus, { asked, folder, focusOn }: Shown): string {
  if (!asked || !focusOn || folder === undefined) return '';
  return status.folders.some((f) => f.path === folder) ? '' : folder;
}

/** What is being read of an indexed folder, else the size of its graph. */
function folderMeta(folder: KnowledgeFolder): string {
  if (jobActive(folder.job)) return jobText(folder.job);
  return folder.index ? graphSize(indexSummary(folder.index)) : '';
}

/** The desktop's bar: which folder shows, when there are several, and its graph. The overview's cards say the latter. */
function folderHead(folder: KnowledgeFolder | null, several: boolean, tab: string): string {
  if (!folder) return '';
  const unread = folder.indexed ? '' : ' (not indexed)';
  const name = several ? `Folder: ${folderLabel(folder)}${unread}` : '';
  const meta = tab === 'overview' || !folder.indexed ? '' : folderMeta(folder);
  return plainText([name, meta].filter(Boolean).join(' · '));
}

/** Reads the folder shown again, from the views that have no key of their own for it. */
function useRefreshKey({ focused, projectId, reload, shown }: BodyProps, folder: KnowledgeFolder | null): void {
  const { link } = useShell();
  const run = useRun();
  const path = shown.tab !== 'overview' && folder?.indexed && !jobActive(folder.job) ? folder.path : '';
  useKeys(focused && path !== '', [{ key: 'shift+r', label: 'refresh', run: () => run(() => indexFolder(link, { projectId, folder: path }).then(reload)) }]);
}

/** What is said above a view: the folder and its graph, a folder that is not the project's, what failed. */
function Notes({ head, foreign, error }: Readonly<{ head: string; foreign: string; error: string | null }>): ReactNode {
  return (
    <>
      {head ? <Message text={head} tone="accent" /> : null}
      {foreign ? <Message text={`${plainText(baseName(foreign))} is not a folder of this project: nothing was asked of its graph. Attach it to the project to read it.`} tone="warning" /> : null}
      {error ? <Message text={plainText(error)} tone="danger" /> : null}
    </>
  );
}

function Body(props: BodyProps): ReactNode {
  const { status, shown, ...rest } = props;
  useFolderPick(props);
  const picked = pickedFolder(status, shown);
  const gate = gateOf(status, picked, ANY_FOLDER.has(shown.tab));
  const folder = shownFolder(status, picked);
  useRefreshKey(props, folder);
  const Chosen = BODIES[shown.tab] ?? OverviewTab;
  const foreign = foreignFolder(status, shown);
  // What was asked of the view goes to a tab only while it is about the folder shown.
  const focusOn = shown.asked && !foreign ? shown.focusOn : undefined;
  return (
    <>
      <Notes head={folderHead(folder, status.folders.length > 1, shown.tab)} foreign={foreign} error={status.error} />
      {gate.kind === 'ready' ? <Chosen key={`${shown.tab}:${gate.folder.path}`} {...rest} focusOn={focusOn} status={status} folder={gate.folder} /> : <GateScreen gate={gate} {...rest} focusOn={focusOn} status={status} />}
    </>
  );
}

export function GraphView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const status = useLoaded(`knowledge:${projectId}`, (link) => readStatus(link, projectId), ['knowledge-changed']);
  const [kept, keep] = useKeptShown(projectId, () => NOTHING);
  const shown = shownNow(kept, target);
  // What another view opened is kept too: coming back by the sidebar shows the tab that was left.
  useEffect(() => {
    if (shown !== kept) keep(() => shown);
  });
  const setTab = (tab: string): void => keep(() => ({ ...shown, tab }));
  const pick = (picked: string): void => keep(() => ({ ...shown, picked, asked: false }));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      <Tabs tabs={TABS} active={shown.tab} onChange={setTab} focused={focused} />
      <State of={status}>{(data) => <Body status={data} shown={shown} projectId={projectId} focused={focused} pick={pick} reload={status.reload} />}</State>
    </box>
  );
}
