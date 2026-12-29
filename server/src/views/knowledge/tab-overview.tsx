// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Overview: the folders and their graphs, and the architecture of the one shown.
import type { ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { indexFolder } from './actions';
import { readArchitecture } from './data';
import type { Row } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { architectureSections } from './sections-graph';
import { folderSection } from './sections-status';
import type { TabProps } from './tab-props';
import { useRun } from './use-actions';
import { useAskAgent, useOpenSymbol } from './use-open';

export function OverviewTab({ projectId, folder, status, focused, pick, reload }: TabProps): ReactNode {
  const { link } = useShell();
  const at = { projectId, folder: folder.path };
  const arch = useLoaded(`knowledge-architecture:${projectId}:${folder.path}`, (engine) => readArchitecture(engine, at), ['knowledge-changed']);
  const cursor = useSectionCursor([folderSection(status), ...(arch.data ? architectureSections(arch.data) : [])]);
  const openSymbol = useOpenSymbol(projectId, folder.path);
  const ask = useAskAgent(projectId, folder.path);
  const run = useRun();
  const index = (): void => run(() => indexFolder(link, { projectId, folder: cursor.row?.path ?? folder.path }).then(reload));
  useKeys(focused, [
    { key: 'r', label: 'index', run: index },
    { key: 'a', label: 'ask an agent', run: () => ask() },
  ]);
  const open = (row: Row): void => {
    if (row.qn) openSymbol(row.qn);
    else if (row.path) pick(row.path);
  };
  return (
    <>
      {arch.loading && !arch.data ? <Message text="Reading the architecture…" /> : null}
      {arch.error ? <Message text={arch.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} onOpen={open} />
    </>
  );
}
