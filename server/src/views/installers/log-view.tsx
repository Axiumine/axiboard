// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show the log" of the check of the installation. A server has no file manager: the engine's log is shown here, followed
// and searched, with its path; its last lines are copied and a copy is saved to send. The copy is the file as it is.
import { constants } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import path from 'node:path';
import { useRef, type ReactNode } from 'react';
import { logFileOf } from '../../engine/log-file';
import { attempt } from '../../ui/attempt';
import type { Dialogs, ViewProps } from '../../ui/contract';
import { useEvery } from '../../ui/every';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { useHost } from '../../ui/host';
import { Message, State, useCopy } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { expandHome } from '../activity/history';
import { LogView, useFolds } from '../forges/log-view';
import { lastLines, readTail, type LogTail } from './log-tail';

const READ_MS = 1000;

const COPY_NAME = 'axiboard-server-log.txt';

/** The whole file to a path that holds nothing yet. */
async function saveCopy(dialogs: Dialogs, file: string): Promise<void> {
  const asked = (await dialogs.prompt({ title: 'Save a copy of the log to', label: 'A file that is not there yet', verb: 'save', initial: path.join('~', COPY_NAME) }))?.trim();
  if (!asked) return;
  const target = expandHome(asked);
  await attempt(dialogs, async () => {
    await copyFile(file, target, constants.COPYFILE_EXCL);
    dialogs.notice(`Saved ${target}`);
  });
}

function Lines({ tail, file, focused }: Readonly<{ tail: LogTail; file: string; focused: boolean }>): ReactNode {
  const { dialogs } = useShell();
  const copy = useCopy();
  const folding = useFolds();
  useKeys(focused, [
    { key: 'y', label: 'copy the last lines', run: () => copy(editableText(lastLines(tail.rows).join('\n'))) },
    { key: 's', label: 'save a copy', run: () => void saveCopy(dialogs, file) },
    { key: 'p', label: 'copy the path', run: () => copy(file) },
  ]);
  return <LogView rows={tail.rows} folding={folding} focused={focused} going empty="The log is empty." />;
}

export function LogPage({ focused }: ViewProps): ReactNode {
  const file = logFileOf(useHost().dataDir);
  const last = useRef<LogTail>(undefined);
  const tail = useLoaded(`log:${file}`, async () => {
    const read = await readTail(file, last.current);
    last.current = read;
    return read;
  });
  useEvery(READ_MS, tail.reload);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={file} tone="text" />
      <State of={tail}>{(data) => <Lines tail={data} file={file} focused={focused} />}</State>
    </box>
  );
}
