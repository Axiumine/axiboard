// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings tab of a project, as the desktop's: Enter changes the row under the cursor, and what it is stands under the
// list. It also offers "Add a folder to the session lists…" from anywhere, as the desktop's Add Folder.
import type { Project } from '@axiboard/shared/remote/dto';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import { useCommands } from '../../ui/command-registry';
import type { FrontProps, ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, useCopy, type ListRow } from '../../ui/kit';
import { projectOf } from '../../ui/target';
import { useOrder } from '../../ui/orders';
import { readProject } from '../files/project';
import { addSessionFolder } from '../sessions/place-menu';
import type { Deps } from '../sessions/session-actions';
import { ProjectPicture } from './picture';
import { repoPageOf } from './repo-page';
import { useProjectSettings } from './settings-data';
import { settingsRows, type SettingsRow } from './settings-rows';

/** Names and branches are others' text. */
function listRow({ title, detail = '', heading, note }: SettingsRow): ListRow {
  if (note) return { title, tone: 'muted', indent: 2 };
  return heading ? { title, tone: 'accent' } : { title: plainText(title), detail: plainText(detail), indent: 2 };
}

/** The repository's page as a link of the terminal: there is no browser here to open it. */
function RepoPage({ folder }: Readonly<{ folder: string }>): ReactNode {
  const url = useLoaded(`repo-page:${folder}`, (link) => repoPageOf(link, folder));
  return url.data ? (
    <box paddingLeft={1} height={1} flexShrink={0} overflow="hidden">
      <text wrapMode="none">
        <a href={url.data}>{url.data}</a>
      </text>
    </box>
  ) : null;
}

function Under({ row, project }: Readonly<{ row: SettingsRow | undefined; project: Project }>): ReactNode {
  if (!row) return null;
  return (
    <box flexDirection="column" flexShrink={0}>
      {row.help ? <Message text={plainText(row.help)} /> : null}
      {row.key === 'icon' && project.icon ? <ProjectPicture project={project} width={12} height={6} /> : null}
      {row.folder ? <RepoPage folder={row.folder} /> : null}
    </box>
  );
}

/** Asked for the Activity rows, as by the Overview: the cursor goes to the first of them, once they are read. */
function useWantedRow(focusOn: ViewTarget['focusOn'], rows: readonly SettingsRow[], select: (key: string) => void): void {
  const wanted = focusOn?.['row'] === 'activity' ? rows.find((row) => row.key.startsWith('activity:'))?.key : undefined;
  useOrder(focusOn, 'row', wanted !== undefined, () => select(String(wanted)));
}

interface SettingsProps {
  readonly project: Project;
  readonly focused: boolean;
  readonly focusOn: ViewTarget['focusOn'];
  readonly reload: () => void;
}

function Settings({ project, focused, focusOn, reload }: SettingsProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const read = useProjectSettings(project);
  const deps: Deps = {
    link,
    dialogs,
    navigation,
    copy,
    reload: () => {
      reload();
      read.reload();
    },
  };
  const rows = settingsRows(read.data, deps);
  const [selected, setSelected] = useState<string | null>(null);
  useWantedRow(focusOn, rows, setSelected);
  const open = (row: SettingsRow): void =>
    void attempt(dialogs, async () => {
      await row.run?.();
    });
  useKeys(focused, [{ key: 'shift+r', run: deps.reload }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <List items={rows} keyOf={(row) => row.key} row={listRow} skips={(row) => !!row.heading} focused={focused} selected={selected} onSelect={(row) => setSelected(row.key)} onOpen={open} filterable />
      <Under row={rows.find((row) => row.key === selected)} project={project} />
    </box>
  );
}

export function ProjectSettingsView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const project = useLoaded(`project-settings:${projectId}`, (link) => readProject(link, projectId), ['projects-changed']);
  return <State of={project}>{(data) => <Settings key={data.id} project={data} focused={focused} focusOn={target.focusOn} reload={project.reload} />}</State>;
}

export function SessionFolderCommand({ data }: FrontProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const run = (): void => void addSessionFolder({ link, dialogs, navigation, reload: data.reload });
  useCommands([{ id: 'add-session-folder', label: 'Add a folder to the session lists…', group: 'Axiboard', run }]);
  return null;
}
