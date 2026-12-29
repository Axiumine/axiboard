// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The most called functions of the folder: the terminal's list in place of the drawing of the graph.
import type { ReactNode } from 'react';
import { useLoaded } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { readHubs } from './data';
import { SectionList, useSectionCursor } from './section-list';
import { hubSections } from './sections-code';
import type { TabProps } from './tab-props';
import { useOpenSymbol } from './use-open';
import { openNamed } from './rows';

export function HubsTab({ projectId, folder, focused }: TabProps): ReactNode {
  const at = { projectId, folder: folder.path };
  const hubs = useLoaded(`knowledge-hubs:${projectId}:${folder.path}`, (link) => readHubs(link, at), ['knowledge-changed']);
  const cursor = useSectionCursor(hubs.data ? hubSections(hubs.data) : []);
  const openSymbol = useOpenSymbol(projectId, folder.path);
  return (
    <>
      {hubs.loading && !hubs.data ? <Message text="Reading the graph…" /> : null}
      {hubs.error ? <Message text={hubs.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} onOpen={openNamed(openSymbol)} />
    </>
  );
}
