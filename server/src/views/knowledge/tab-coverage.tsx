// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Coverage: what the folder's graph does not hold, the repositories inside it and the graphs that repeat it.
import type { ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { attachFolder, deleteInnerGraph, ensureIgnoreFile } from './actions';
import { readGaps, readModules } from './data';
import type { Row } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { coverageSections } from './sections-status';
import type { TabProps } from './tab-props';
import { useRun } from './use-actions';

function useCoverageActions({ projectId, folder, reload }: TabProps) {
  const { link, dialogs } = useShell();
  const run = useRun();
  const attach = (row: Row, sectionId: string): void => {
    const path = row.path;
    if (sectionId !== 'modules' || !path) return;
    run(async () => {
      await attachFolder(link, projectId, path);
      reload();
    });
  };
  const remove = (name: string): void =>
    run(async () => {
      if (!(await dialogs.confirm({ title: `Delete the graph of ${name}?`, text: 'It only repeats part of the graph of this folder. The folder is not touched.', yes: 'Delete graph', danger: true }))) return;
      await deleteInnerGraph(link, { projectId, folder: folder.path }, name);
      reload();
    });
  const ignore = (): void =>
    run(async () => {
      const file = await ensureIgnoreFile(link, folder.path);
      dialogs.notice(`Ignore rules: ${folder.path}/${file}`);
    });
  return { attach, remove, ignore };
}

export function CoverageTab(props: TabProps): ReactNode {
  const { projectId, folder, focused } = props;
  const at = { projectId, folder: folder.path };
  const read = useLoaded(`knowledge-coverage:${projectId}:${folder.path}`, (link) => Promise.all([readGaps(link, at), readModules(link, at)]), ['knowledge-changed']);
  const cursor = useSectionCursor(read.data ? coverageSections(read.data[0], read.data[1], folder) : []);
  const actions = useCoverageActions(props);
  const inner = cursor.sectionId === 'inner' ? cursor.row : null;
  useKeys(focused, [
    { key: 'o', label: 'ignore rules', run: actions.ignore },
    { key: 'd', label: inner ? 'delete graph' : '', run: () => (inner ? actions.remove(inner.id) : undefined) },
  ]);
  return (
    <>
      {read.loading && !read.data ? <Message text="Reading the index…" /> : null}
      {read.error ? <Message text={read.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} onOpen={actions.attach} />
    </>
  );
}
