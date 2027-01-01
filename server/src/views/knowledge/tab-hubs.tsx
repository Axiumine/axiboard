// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The most called functions of the folder: the terminal's list in place of the drawing of the graph.
import type { ReactNode } from 'react';
import type { Hub } from '@axiboard/shared/knowledge-hubs';
import { useLoaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { readHubs } from './data';
import { createCells, keptData } from './kept';
import { SectionList, useSectionCursor } from './section-list';
import { hubSections } from './sections-code';
import type { TabProps } from './tab-props';
import { useOpenRow } from './use-open';

const useKeptHubs = createCells<Hub[]>();

export function HubsTab({ projectId, folder, focused }: TabProps): ReactNode {
  const at = { projectId, folder: folder.path };
  const hubs = useLoaded(`knowledge-hubs:${projectId}:${folder.path}`, (link) => readHubs(link, at), ['knowledge-changed']);
  const data = keptData(useKeptHubs(`${projectId}\n${folder.path}`), hubs.data);
  const cursor = useSectionCursor(data ? hubSections(data) : [], `hubs\n${projectId}\n${folder.path}`);
  const openRow = useOpenRow(projectId, folder.path);
  return (
    <>
      {hubs.loading && !data ? <Message text="Reading the graph…" /> : null}
      {hubs.error ? <Message text={plainText(hubs.error)} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} onOpen={openRow} />
    </>
  );
}
