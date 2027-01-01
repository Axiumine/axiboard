// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Timeline of a file or folder, what one of its commits changed in the file, and the file as it was then.
import { useState, type ReactNode } from 'react';
import type { Project, ProjectFolder } from '@axiboard/shared/remote/dto';
import type { Timeline, TimelineEntry } from '@axiboard/shared/remote/dto-git';
import type { ViewProps } from '../../ui/contract';
import { escapeIsHeld, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { act, CodeText, DiffView, List, Message, State, useCopy } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { projectOf } from '../../ui/target';
import { readProject } from './project';
import { timelineDiff, timelineNote, timelineRows, timelineVersion, type TimelineRow } from './timeline-data';
import { repositoryOf, timelineBindings, timelineItems, type RowActions } from './timeline-menu';

interface Of {
  readonly root: string;
  readonly path: string;
}

/** What stands in the place of the commits: what one changed in the file, or the file as one left it. */
type Opened = { readonly row: TimelineRow } | { readonly version: TimelineEntry };

/** Escape goes back to the commits. */
function useBack(focused: boolean, back: () => void): void {
  // A diff that finds holds Escape.
  const leave = (): void => {
    if (!escapeIsHeld()) back();
  };
  useKeys(focused, [{ key: 'escape', label: 'back', run: leave }]);
}

function Change({ file, row, focused, back }: Readonly<{ file: Of; row: TimelineRow; focused: boolean; back: () => void }>): ReactNode {
  const diff = useLoaded(row.key, (link) => timelineDiff(link, file, row));
  useBack(focused, back);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={row.entry ? `${row.entry.shortHash} · ${plainText(row.entry.subject)}` : row.subject} />
      <State of={diff}>{(text) => (text ? <DiffView diff={text} path={file.path} focused={focused} /> : <Message text="The text of the file did not change." />)}</State>
    </box>
  );
}

function Version({ file, entry, focused, back }: Readonly<{ file: Of; entry: TimelineEntry; focused: boolean; back: () => void }>): ReactNode {
  const text = useLoaded(`version:${entry.hash}`, (link) => timelineVersion(link, file, entry));
  useBack(focused, back);
  const name = String(file.path.split('/').pop());
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(`${name} at ${entry.shortHash}`)} tone="accent" />
      <Message text={plainText(entry.subject)} />
      <State of={text}>{(content) => <CodeText content={content} path={file.path} focused={focused} />}</State>
    </box>
  );
}

interface CommitsProps {
  readonly data: Timeline;
  readonly file: Of;
  readonly isFolder: boolean;
  readonly focused: boolean;
  readonly projectId: string;
  readonly folders: readonly ProjectFolder[];
}

/** What can be done with the commit the cursor is on, as its menu and its keys. */
function useRowActions({ data, isFolder, projectId, folders }: CommitsProps, open: (opened: Opened) => void): (row: TimelineRow) => RowActions {
  const { dialogs, navigation } = useShell();
  const copy = useCopy();
  const repository = repositoryOf(folders, data.repoRoot);
  return (row) => ({
    isFolder,
    repository,
    changes: () => open({ row }),
    version: (entry) => open({ version: entry }),
    history: ({ hash }) => {
      if (repository) navigation.open('git.graph', { projectId, folder: repository.path, focusOn: { commit: hash } });
      else dialogs.notice('Attach the repository to the project to see the commit in History.', 'error');
    },
    copy,
  });
}

function Commits(props: Readonly<CommitsProps>): ReactNode {
  const { data, file, isFolder, focused } = props;
  const { dialogs } = useShell();
  const [open, setOpen] = useState<Opened | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const actionsOf = useRowActions(props, setOpen);
  const rows = timelineRows(data, isFolder);
  const current = rows.find((row) => row.key === selected) ?? rows[0];
  const items = current ? timelineItems(current, actionsOf(current)) : [];
  const menu = async (row: TimelineRow): Promise<void> => {
    const choices = timelineItems(row, actionsOf(row));
    const picked = await dialogs.pick({ title: row.entry ? row.entry.shortHash : 'Working tree', choices });
    choices.find((one) => one.id === picked)?.run();
  };
  useKeys(focused && !open, [...timelineBindings(items), { key: '.', label: 'menu', run: () => rows.filter((row) => row === current).forEach((row) => void menu(row)) }]);
  const back = (): void => setOpen(null);
  if (open && 'row' in open) return <Change file={file} row={open.row} focused={focused} back={back} />;
  if (open) return <Version file={file} entry={open.version} focused={focused} back={back} />;
  // A folder's commit has no text of its own to show: it opens in the History.
  const wanted = isFolder ? 'history' : 'changes';
  const enter = (row: TimelineRow): void =>
    timelineItems(row, actionsOf(row))
      .filter((one) => one.id === wanted)
      .forEach((one) => one.run());
  return (
    <List
      items={rows}
      keyOf={(row) => row.key}
      row={(row) => ({ title: plainText(row.subject), detail: plainText(row.meta), mark: row.entry ? '●' : '○', tone: row.entry ? 'accent' : 'warning' })}
      selected={selected}
      onSelect={(row) => setSelected(row.key)}
      onOpen={enter}
      onMenu={(row) => void menu(row)}
      focused={focused}
      empty={timelineNote(data)}
      filterable
    />
  );
}

const folderList = (project: Project | undefined): readonly ProjectFolder[] => project?.folders ?? [];

function History({ root, path, isFolder, focused, projectId }: Readonly<Of & { isFolder: boolean; focused: boolean; projectId: string }>): ReactNode {
  const data = useLoaded(`${root}\n${path}`, (link) => act(link, 'get-file-timeline', root, path));
  const project = useLoaded(projectId, (link) => readProject(link, projectId), ['projects-changed']);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Timeline · ${plainText(path)}`} />
      <State of={data}>{(timeline) => <Commits data={timeline} file={{ root, path }} isFolder={isFolder} focused={focused} projectId={projectId} folders={folderList(project.data)} />}</State>
    </box>
  );
}

export function TimelineView({ target, focused }: ViewProps): ReactNode {
  const root = target.folder;
  const path = target.focusOn?.path;
  if (!root || !path) return <Message text="Choose a file in Files, then press t." />;
  return <History root={root} path={path} isFolder={target.focusOn.dir === '1'} focused={focused} projectId={projectOf(target)} />;
}
