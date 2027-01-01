// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's language servers: on or off for the project, and how to install those the computer has not.
import { useState, type ReactNode } from 'react';
import type { LanguageServerDto } from '@axiboard/shared/remote/dto-lsp';
import { useCopy } from '../../ui/clipboard';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { detectLanguages, LOOKING, readLanguageServers, serverSections, setServer, switchOnLanguageServers } from './lsp';
import type { LanguageServers } from './lsp';
import { SectionList, useSectionCursor } from './section-list';
import { useRun } from './use-actions';
import { projectOf } from '../../ui/target';

interface Keys {
  readonly projectId: string;
  readonly focused: boolean;
  readonly read: LanguageServers | undefined;
  /** The server the cursor is on. */
  readonly server: LanguageServerDto | undefined;
  readonly others: boolean;
  readonly toggleOthers: () => void;
  readonly then: (job: () => Promise<void>) => void;
}

function useLanguageKeys({ projectId, focused, read, server, others, toggleOthers, then }: Keys): void {
  const { link } = useShell();
  const copy = useCopy();
  const missing = server && !server.installed ? server : null;
  useKeys(focused, [
    { key: 'r', label: 'detect again', run: () => then(() => detectLanguages(link, projectId)) },
    { key: 'o', label: others ? 'hide others' : 'other languages', run: toggleOthers },
    { key: 's', label: read?.appOn === false ? 'switch on' : '', run: () => then(() => switchOnLanguageServers(link)) },
    { key: 'c', label: missing ? 'copy install command' : '', run: () => (missing ? copy(missing.install) : undefined) },
  ]);
}

export function LanguagesView({ target, focused }: ViewProps): ReactNode {
  const { link } = useShell();
  const projectId = projectOf(target);
  // Switching them on or off for the whole app is a setting: a change made elsewhere is heard with it.
  const read = useLoaded(`knowledge-languages:${projectId}`, (engine) => readLanguageServers(engine, projectId), ['global-settings-changed']);
  const [others, setOthers] = useState(false);
  const cursor = useSectionCursor(read.data ? serverSections(read.data, others) : []);
  const run = useRun();
  const then = (job: () => Promise<void>): void =>
    run(async () => {
      await job();
      read.reload();
    });
  const server = read.data?.servers.find((one) => one.id === cursor.row?.id);
  useLanguageKeys({ projectId, focused, read: read.data, server, others, toggleOthers: () => setOthers((on) => !on), then });
  const toggle = (): void => {
    if (server) then(() => setServer(link, projectId, { id: server.id, enabled: !server.enabled }));
  };
  return (
    <>
      {read.loading && !read.data ? <Message text={LOOKING} /> : null}
      {read.error ? <Message text={read.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} onOpen={toggle} />
    </>
  );
}
