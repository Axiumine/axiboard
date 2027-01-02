// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of Agents & Squads: the squads and the agents, each exported whole to a path and imported from a file
// or a text, and each put back to what Axiboard brings. An import shows what it would bring, and only then brings it.
import { AGENTS_FILE_WORDS, changedText, exportedAgentsText, importChanges, importedAgentsText, importItemLine, importSummary, RESTORE_QUESTIONS, SQUADS_WORDS } from '@axiboard/shared/agents-squads-text';
import { isRecord } from '@axiboard/shared/is-record';
import type { AgentsFileKind, AgentsImportItem, AgentsImportPreview } from '@axiboard/shared/remote/dto-agents-squads';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { useState, type ReactNode } from 'react';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { List, Message, plainText, type ListRow } from '../../ui/kit';
import type { Line } from '../../ui/styled-lines';
import { accepted, attempt } from '../../ui/attempt';
import type { Link } from '../../link/link';
import { pickFolder } from '../sessions/folder-picker';
import { pickFile } from './file-pick';
import { plural } from './model';
import { namesOf, titled } from './package-lines';
import { ReadPage, type Readable } from './read-page';
import { useChangedAgents, useSquads } from './roster-data';
import { restoreSquads } from './squad-actions';

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

/** What one message may carry to the engine (src/main/remote-agents-squads.ts). */
const MOST_BYTES = 8 * 1024 * 1024;
const KINDS: Readonly<Record<AgentsFileKind, string>> = { squads: 'squad', agents: 'agent' };

/** Writes a new file; one of that name is written over only after a yes of its own. */
async function written(dialogs: Dialogs, path: string, text: string): Promise<boolean> {
  try {
    await writeFile(path, text, { flag: 'wx' });
    return true;
  } catch (error) {
    if (!isRecord(error) || error['code'] !== 'EEXIST') throw error;
    if (!(await dialogs.confirm({ title: `Replace ${basename(path)}?`, text: 'A file of that name is already there.', yes: 'Replace', danger: true }))) return false;
    await writeFile(path, text);
    return true;
  }
}

/** The words of what was written; '' when the user left. */
async function exportFile({ link, dialogs }: Asking, kind: AgentsFileKind): Promise<string> {
  const { text, count } = accepted(await link.request('get-agents-file', kind, null));
  const folder = await pickFolder(link, dialogs);
  if (folder === null) return '';
  const name = (await dialogs.prompt({ title: 'Name of the file', label: 'A file name that ends in .json', verb: 'export', initial: `axiboard-${kind}.json` }))?.trim();
  if (!name) return '';
  const path = join(folder, name);
  const holds = `${plural(count, KINDS[kind])}, ${text.length} characters. ${SQUADS_WORDS.exportNote}`;
  if (!(await dialogs.confirm({ title: `Write ${path}?`, text: holds, yes: 'Write' }))) return '';
  return (await written(dialogs, path, text)) ? exportedAgentsText(kind, count) : '';
}

/** The text of a file of the computer, or one pasted; null when the user leaves. */
async function chosenText({ link, dialogs }: Asking): Promise<string | null> {
  const from = await dialogs.pick({
    title: SQUADS_WORDS.importTitle,
    choices: [
      { id: 'file', title: SQUADS_WORDS.chooseFile },
      { id: 'paste', title: SQUADS_WORDS.paste },
    ],
  });
  if (from === 'paste') return dialogs.prompt({ title: SQUADS_WORDS.paste, label: 'The text of a file that an export wrote', verb: 'import', multiline: true });
  if (from !== 'file') return null;
  const file = await pickFile(link, dialogs, SQUADS_WORDS.chooseFile);
  if (file === null) return null;
  const found = await stat(file);
  // A path can be written: a pipe or a device would be read for ever.
  if (!found.isFile()) throw new Error('That is not a file.');
  if (found.size > MOST_BYTES) throw new Error('This file is too large for a list of agents or of squads.');
  return readFile(file, 'utf8');
}

const itemLines = (item: AgentsImportItem): Line[] => [{ text: '' }, { text: `${item.name} · ${importItemLine(item)}`, strong: true }, ...titled('Look at', item.warnings, 'warning'), ...titled('What happens', item.notes, 'muted')];

function linesOf(preview: AgentsImportPreview, changes: readonly AgentsImportItem[]): Line[] {
  const wrong = preview.wrong.map(({ name, reason }) => `${name}: ${reason}`);
  const arrives: Line[] = changes.some(({ what }) => what === 'agent') ? [{ text: SQUADS_WORDS.arrives, tone: 'muted' }] : [];
  return [{ text: importSummary(preview), strong: true }, ...titled('Not imported', wrong, 'warning'), ...changes.flatMap(itemLines), ...arrives];
}

const filesOf = (changes: readonly AgentsImportItem[]): Readable[] => changes.flatMap((item) => item.files.map(({ path, text }) => ({ id: `${item.what}:${item.id}:${path}`, title: `${item.name}/${path}`, read: () => text })));

/** What an import would bring. `done` is told what was brought, or '' to leave it. */
function ImportPreview({ preview, focused, done }: Readonly<{ preview: AgentsImportPreview; focused: boolean; done: (said: string) => void }>): ReactNode {
  const { link, dialogs } = useShell();
  const changes = importChanges(preview);
  const write = async (): Promise<void> => {
    const names = namesOf(changes.map(({ name }) => plainText(name)));
    if (!(await dialogs.confirm({ title: 'Import what is shown?', text: `${importSummary(preview)}: ${names}`, yes: 'Import', allows: true }))) return;
    await attempt(dialogs, async () => done(importedAgentsText(accepted(await link.request('import-agents-file', preview.token)))));
  };
  const importing = changes.length ? [{ key: 'i', label: 'import', run: () => void write() }] : [];
  return <ReadPage lines={linesOf(preview, changes)} files={filesOf(changes)} focused={focused} keys={[...importing, { key: 'escape', label: SQUADS_WORDS.another.toLowerCase(), run: () => done('') }]} />;
}

interface Row {
  readonly id: string;
  readonly row: ListRow;
  readonly run: () => unknown;
}

function fileRows(kind: AgentsFileKind, { save, load }: { save: (kind: AgentsFileKind) => unknown; load: () => unknown }): Row[] {
  const { title, about } = AGENTS_FILE_WORDS[kind];
  return [
    { id: `export:${kind}`, row: { title: `${title} · Export…`, detail: about }, run: () => save(kind) },
    { id: `import:${kind}`, row: { title: `${title} · Import…`, detail: SQUADS_WORDS.importNote }, run: load },
  ];
}

const restoreRow = (kind: AgentsFileKind, count: number, run: () => unknown): Row => {
  const what = kind === 'squads' ? 'The squads of Axiboard' : 'The agents of the catalog';
  const restore = (): void => {
    // With nothing changed there is nothing to put back.
    if (count) run();
  };
  return { id: `restore:${kind}`, row: { title: `${what} · Restore defaults`, detail: changedText(kind, count), tone: count ? 'text' : 'muted' }, run: restore };
};

function useFileRows(say: (said: string) => void, shown: (preview: AgentsImportPreview) => void): Row[] {
  const { link, dialogs, navigation } = useShell();
  const squads = useSquads();
  const changed = useChangedAgents();
  const save = (kind: AgentsFileKind): Promise<boolean> => attempt(dialogs, async () => say(await exportFile({ link, dialogs }, kind)));
  const load = (): Promise<boolean> =>
    attempt(dialogs, async () => {
      const text = await chosenText({ link, dialogs });
      if (text?.trim()) shown(accepted(await link.request('read-agents-file', text)));
    });
  const agents = async (): Promise<void> => {
    if (!(await dialogs.confirm({ ...RESTORE_QUESTIONS.agents, danger: true }))) return;
    await attempt(dialogs, async () => accepted(await link.request('restore-default-agents')));
    changed.reload();
  };
  const restoreAll = (): Promise<void> => restoreSquads({ link, dialogs, navigation, reload: squads.reload });
  return [...fileRows('squads', { save, load }), restoreRow('squads', squads.data?.changedDefaults ?? 0, restoreAll), ...fileRows('agents', { save, load }), restoreRow('agents', changed.data?.length ?? 0, agents)];
}

export function AgentsFiles({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const [said, setSaid] = useState('');
  const [preview, setPreview] = useState<AgentsImportPreview | null>(null);
  const rows = useFileRows(setSaid, setPreview);
  const done = (words: string): void => {
    setPreview(null);
    setSaid(words);
  };
  if (preview) return <ImportPreview preview={preview} focused={focused} done={done} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={said} tone="ok" />
      <List items={rows} keyOf={(one) => one.id} row={(one) => one.row} focused={focused} onOpen={(one) => void one.run()} />
    </box>
  );
}
