// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Export…": every file of the folder that will be saved, and what was taken out of it, before anything is written.
import { exportedText, exportTitle, PACKAGE_WORDS, removedLines } from '@axiboard/shared/agents-learn-package';
import type { AgentExportPreview, AgentExportScope } from '@axiboard/shared/remote/dto-agents-package';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, plainText, State } from '../../ui/kit';
import type { Line } from '../../ui/styled-lines';
import { accepted, attempt } from '../../ui/attempt';
import { pickFolder } from '../sessions/folder-picker';
import { namesOf, titled } from './package-lines';
import { ReadPage, type Readable } from './read-page';

interface Choice {
  readonly whole: boolean;
  readonly memory: boolean;
}

function choiceLines({ whole, memory }: Choice): Line[] {
  const [title, note] = whole ? [PACKAGE_WORDS.whole, PACKAGE_WORDS.wholeNote] : [PACKAGE_WORDS.share, PACKAGE_WORDS.shareNote];
  const box: Line[] = whole ? [] : [{ text: `${memory ? '[x]' : '[ ]'} ${PACKAGE_WORDS.includeMemory}` }];
  return [{ text: `${PACKAGE_WORDS.scope}: ${title}`, strong: true }, { text: note, tone: 'muted' }, ...box, { text: '' }];
}

function linesOf(preview: AgentExportPreview, choice: Choice): Line[] {
  const removed = removedLines(preview.removed);
  const nothing = choice.whole ? PACKAGE_WORDS.nothingSecret : PACKAGE_WORDS.nothingTaken;
  return [
    ...choiceLines(choice),
    ...titled(
      'Files',
      preview.files.map(({ path }) => path),
      'muted',
    ),
    ...(removed.length ? titled(PACKAGE_WORDS.takenOut, removed, 'warning') : [{ text: nothing, tone: 'muted' as const }]),
    ...titled(PACKAGE_WORDS.leftOut, preview.leftOut, 'muted'),
  ];
}

const filesOf = ({ files }: AgentExportPreview): Readable[] => files.map(({ path, text }) => ({ id: path, title: path, read: () => text }));

/** The folder is picked, and the yes names it and what goes in it. A refused save reads the preview again. */
function useSave(id: string, scope: AgentExportScope, reload: () => void) {
  const { link, dialogs, navigation } = useShell();
  return async ({ files, hash }: AgentExportPreview): Promise<void> => {
    const folder = await pickFolder(link, dialogs);
    if (folder === null) return;
    const names = namesOf(files.map(({ path }) => plainText(path)));
    if (!(await dialogs.confirm({ title: `Save a new folder in ${folder}?`, text: `${files.length} files: ${names}`, yes: 'Save' }))) return;
    const done = await attempt(dialogs, async () => {
      const saved = accepted(await link.request('save-agent-export-to', id, scope, hash, folder));
      dialogs.notice(exportedText(saved.folder));
      navigation.close();
    });
    if (!done) reload();
  };
}

function Export({ id, name, focused }: Readonly<{ id: string; name: string; focused: boolean }>): ReactNode {
  const [choice, setChoice] = useState<Choice>({ whole: false, memory: false });
  const scope: AgentExportScope = choice.whole ? 'all' : choice.memory;
  const loaded = useLoaded(`export:${id}:${String(scope)}`, async (link) => accepted(await link.request('preview-agent-export', id, scope)));
  const save = useSave(id, scope, loaded.reload);
  const { data } = loaded;
  const memory = choice.whole ? [] : [{ key: 'm', label: 'memory', run: () => setChoice({ ...choice, memory: !choice.memory }) }];
  const saving = data ? [{ key: 's', label: 'save…', run: () => void save(data) }] : [];
  useKeys(focused, [{ key: 'w', label: choice.whole ? 'a copy to share' : 'all of it', run: () => setChoice({ ...choice, whole: !choice.whole }) }, ...memory, ...saving]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(exportTitle(name))} tone="accent" />
      <State of={loaded}>{(preview) => <ReadPage lines={linesOf(preview, choice)} files={filesOf(preview)} focused={focused} />}</State>
    </box>
  );
}

export function AgentExportView({ target, focused }: ViewProps): ReactNode {
  // The engine says there is no such agent when none was named.
  const id = String(target.focusOn?.['id']);
  return <Export key={id} id={id} name={target.focusOn?.['name'] ?? ''} focused={focused} />;
}
