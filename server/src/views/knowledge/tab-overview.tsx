// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Overview: the folders and their graphs, the architecture of the one shown, what its graph holds and its call cycles.
import type { ReactNode } from 'react';
import { jobActive } from '@axiboard/shared/knowledge-model';
import type { Architecture } from '@axiboard/shared/knowledge-model';
import { baseName } from '@axiboard/shared/overview/paths';
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { indexFolder } from './actions';
import { readCycles, readOverview } from './data';
import type { Overview } from './data';
import { createCells, keptData } from './kept';
import type { Row, Section } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { architectureSections, cycleSection, schemaSection } from './sections-graph';
import { folderSection } from './sections-status';
import type { TabProps } from './tab-props';
import { createAsks, useAsked, useRun } from './use-actions';
import { useAskAgent, useOpenRow } from './use-open';

const useKeptOverview = createCells<Overview>();
const useKeptCycles = createAsks<Architecture>();

interface Read {
  readonly status: KnowledgeStatus;
  readonly folder: KnowledgeFolder;
  readonly data: Overview | undefined;
  readonly cycles: Architecture | undefined;
}

function sectionsOf({ status, folder, data, cycles }: Read): Section[] {
  const found = cycles ? [cycleSection(cycles)] : [];
  const title: Section = { id: 'architecture', title: `Architecture of ${baseName(folder.path)}`, rows: [] };
  const read = data ? [title, ...architectureSections(data.arch), schemaSection(data.schema)] : [];
  return [folderSection(status), ...found, ...read];
}

/** The keys of the view: index the folder under the cursor, else the one shown. */
function useOverviewKeys({ projectId, folder, status, focused, reload }: TabProps, row: Row | null, cycles: () => void): void {
  const { link } = useShell();
  const run = useRun();
  const ask = useAskAgent(projectId, folder.path);
  const target = status.folders.find((f) => f.path === row?.path) ?? folder;
  const busy = jobActive(target.job);
  const named = target.indexed ? 'refresh' : 'index';
  useKeys(focused, [
    { key: 'r', label: busy ? '' : named, run: () => (busy ? undefined : run(() => indexFolder(link, { projectId, folder: target.path }).then(reload))) },
    { key: 'a', label: 'ask an agent', run: () => ask() },
    { key: 'c', label: 'find call cycles', run: cycles },
  ]);
}

/** A row's own: a folder is picked, a cycle asks which of its symbols, anything else opens. */
function useOpen({ projectId, folder, pick }: TabProps): (row: Row) => void {
  const { dialogs } = useShell();
  const run = useRun();
  const openRow = useOpenRow(projectId, folder.path);
  const member = (members: readonly string[]): void =>
    run(async () => {
      const qn = await dialogs.pick({ title: 'Call cycle', choices: members.map((one) => ({ id: one, title: plainText(one) })) });
      if (qn !== null) openRow({ id: qn, title: qn, qn });
    });
  return (row) => {
    if (row.members) member(row.members);
    else if (row.path) pick(row.path);
    else openRow(row);
  };
}

export function OverviewTab(props: TabProps): ReactNode {
  const { projectId, folder, status, focused } = props;
  const { link } = useShell();
  const at = { projectId, folder: folder.path };
  const key = `${projectId}\n${folder.path}`;
  const kept = useKeptOverview(key);
  const read = useLoaded(`knowledge-overview:${key}`, (engine) => readOverview(engine, at), ['knowledge-changed']);
  const cycles = useAsked(useKeptCycles(key));
  const data = keptData(kept, read.data);
  const cursor = useSectionCursor(sectionsOf({ status, folder, data, cycles: cycles.data }), `overview\n${key}`);
  useOverviewKeys(props, cursor.row, () => cycles.ask(() => readCycles(link, at)));
  const open = useOpen(props);
  return (
    <>
      {read.loading && !data ? <Message text="Reading the architecture…" /> : null}
      {cycles.loading ? <Message text="Looking…" /> : null}
      {read.error ? <Message text={plainText(read.error)} tone="danger" /> : null}
      {cycles.error ? <Message text={cycles.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} onOpen={open} />
    </>
  );
}
