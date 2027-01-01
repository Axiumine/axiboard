// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Import an agent or a subagent": an exported folder, a subagent's file, or one of the subagents of a project's
// folders. Read what will be made, then make it. It waits for the user's approval.
import { importedRunsWith, PACKAGE_WORDS } from '@axiboard/shared/agents-learn-package';
import { ADD_PROJECT_FOR_SESSION } from '@axiboard/shared/agents-actions-text';
import type { AgentImportPreview } from '@axiboard/shared/remote/dto-agents-package';
import type { Project } from '@axiboard/shared/remote/dto';
import { useState, type ReactNode } from 'react';
import type { Dialogs, ViewProps } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { List, Message, plainText } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import type { Line } from '../../ui/styled-lines';
import { accepted, attempt } from '../../ui/attempt';
import type { Link } from '../../link/link';
import { pickFolder } from '../sessions/folder-picker';
import { pickProject } from './project-pick';
import { pickFile } from './file-pick';
import { cliName } from './model';
import { titled } from './package-lines';
import { ReadPage, type Readable } from './read-page';

type Source = 'folder' | 'file' | 'project';

const SOURCES: readonly { id: Source; title: string }[] = [
  { id: 'folder', title: PACKAGE_WORDS.chooseFolder },
  { id: 'file', title: PACKAGE_WORDS.chooseFile },
  { id: 'project', title: PACKAGE_WORDS.ofProject },
];

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

async function fromProject({ link, dialogs }: Asking, projects: readonly Project[]): Promise<AgentImportPreview | null> {
  const project = await pickProject(dialogs, projects, { title: PACKAGE_WORDS.ofProject, none: ADD_PROJECT_FOR_SESSION });
  if (!project) return null;
  const found = accepted(await link.request('get-importable-subagents', project.id));
  if (!found.length) {
    dialogs.notice(PACKAGE_WORDS.noSubagent);
    return null;
  }
  const path = await dialogs.pick({ title: project.name, choices: found.map((one) => ({ id: one.path, title: plainText(one.name), detail: plainText(`${one.description} · ${one.source}`) })) });
  return path === null ? null : accepted(await link.request('read-importable-subagent', path));
}

/** What the source picked would make; null when the user leaves. */
async function previewFrom(asking: Asking, source: Source, projects: readonly Project[]): Promise<AgentImportPreview | null> {
  const { link, dialogs } = asking;
  if (source === 'project') return fromProject(asking, projects);
  const path = source === 'folder' ? await pickFolder(link, dialogs) : await pickFile(link, dialogs, PACKAGE_WORDS.chooseFile);
  return path === null ? null : accepted(await link.request('read-agent-import', { kind: source, path }));
}

function linesOf(preview: AgentImportPreview, asItWas: boolean): Line[] {
  const whole: Line[] = preview.isWhole ? [{ text: `${asItWas ? '[x]' : '[ ]'} ${PACKAGE_WORDS.asItWas}` }, { text: PACKAGE_WORDS.asItWasNote, tone: 'muted' }] : [];
  const arrives: Line[] = asItWas ? [] : [{ text: PACKAGE_WORDS.arrives, tone: 'muted' }];
  return [
    { text: preview.name, strong: true },
    { text: preview.role },
    { text: importedRunsWith(cliName(preview.cli), preview), tone: 'muted' },
    ...titled(PACKAGE_WORDS.warnings, preview.warnings, 'warning'),
    ...titled(PACKAGE_WORDS.notes, preview.notes, 'muted'),
    ...titled(
      'Files',
      preview.files.map(({ path }) => path),
      'muted',
    ),
    ...whole,
    ...arrives,
  ];
}

const filesOf = ({ files }: AgentImportPreview): Readable[] => files.map(({ path, text }) => ({ id: path, title: path, read: () => text }));

function Preview({ preview, focused, back }: Readonly<{ preview: AgentImportPreview; focused: boolean; back: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [asItWas, setAsItWas] = useState(false);
  const make = async (): Promise<void> => {
    const text = asItWas ? PACKAGE_WORDS.asItWasNote : PACKAGE_WORDS.arrives;
    // As it was it comes approved, with what it may do: that yes starts on No.
    if (!(await dialogs.confirm({ title: `Import ${plainText(preview.name)}?`, text, yes: PACKAGE_WORDS.importButton, danger: asItWas, allows: true }))) return;
    await attempt(dialogs, async () => {
      const made = accepted(await link.request('import-agent', preview.token, asItWas));
      navigation.open('agents.page', { focusOn: { id: made.id, tab: 'overview' } });
    });
  };
  const whole = preview.isWhole ? [{ key: 'b', label: 'as it was', run: () => setAsItWas(!asItWas) }] : [];
  const keys = [{ key: 'i', label: 'import', run: () => void make() }, ...whole, { key: 'escape', label: PACKAGE_WORDS.another.toLowerCase(), run: back }];
  return <ReadPage lines={linesOf(preview, asItWas)} files={filesOf(preview)} focused={focused} keys={keys} />;
}

export function AgentImportView({ focused }: ViewProps): ReactNode {
  const { link, dialogs } = useShell();
  const { projects } = useLiveSessions();
  const [preview, setPreview] = useState<AgentImportPreview | null>(null);
  const choose = (source: Source): Promise<boolean> => attempt(dialogs, async () => setPreview(await previewFrom({ link, dialogs }, source, projects)));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={PACKAGE_WORDS.importTitle} tone="accent" />
      {preview ? <Preview preview={preview} focused={focused} back={() => setPreview(null)} /> : <List items={SOURCES} keyOf={(one) => one.id} row={(one) => ({ title: one.title })} focused={focused} onOpen={(one) => void choose(one.id)} />}
    </box>
  );
}
