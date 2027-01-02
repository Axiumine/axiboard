// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New project, as the desktop's dialog: the form beside what Create will make. Where there is room for one side only,
// "p" shows the other.
import { fieldsOf } from '@axiboard/shared/quota-bars';
import { isList } from '@axiboard/shared/is-record';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { accepted } from '../../ui/attempt';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { List, Message, plainText, Scroll, Split, type ListRow } from '../../ui/kit';
import { useBusy } from '../attempt';
import { createProject, type Editing } from './new-actions';
import { createProblem, EMPTY, previewLines } from './new-model';
import { newRows, type Made, type NewRow } from './new-rows';

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The templates there are to choose from; none where the engine has no templates. */
function useTemplates(): Pick<Made, 'templates' | 'templateError'> {
  const loaded = useLoaded('templates', async (link) => (link.has('list-templates') ? accepted(await link.request('list-templates')) : {}));
  const { templates } = fieldsOf(loaded.data);
  const listed = (isList(templates) ? templates : []).map((template) => {
    const { kind, name, description } = fieldsOf(template);
    return { id: textOf(kind), title: textOf(name), detail: textOf(description) };
  });
  return { templates: listed, templateError: loaded.error };
}

/** The computer's projects folder, as the preview writes it. */
function useRoot(): string {
  const loaded = useLoaded('projects-root', async (link) => (link.has('get-projects-root') ? textOf(await link.request('get-projects-root')) : ''));
  return loaded.data || '~/Axiboard';
}

/** Names of folders, files and branches are others' text. */
function listRow({ title, detail = '', state, heading, note }: NewRow): ListRow {
  if (note) return { title: plainText(title), tone: 'muted', indent: 2 };
  return heading ? { title: plainText(title), tone: 'accent' } : { title: plainText(title), detail: plainText(detail), state, indent: 2 };
}

function Preview({ lines, focused }: Readonly<{ lines: readonly string[]; focused: boolean }>): ReactNode {
  return (
    <Scroll focused={focused} wrap>
      <box flexDirection="column" flexShrink={0}>
        <Message text="What you get" tone="accent" />
        {lines.map((line, at) => (
          <Message key={`${at}:${line}`} text={plainText(line) || ' '} tone="text" />
        ))}
      </box>
    </Scroll>
  );
}

/**
 * Says that the form is kept no more, and whether it is still on screen. While the project is made it is not lost by
 * leaving: `left` is told then, and only quitting asks.
 */
function useDone(written: boolean, making: boolean, left: () => void): () => boolean {
  const what = making ? 'the new project, still being made' : 'the new project';
  const saved = useUnsaved(written ? what : null, making);
  const here = useRef(true);
  const now = useRef({ making, left, made: false });
  now.current = { ...now.current, making, left };
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      if (now.current.making && !now.current.made) now.current.left();
    };
  }, []);
  return () => {
    now.current.made = true;
    saved();
    return here.current;
  };
}

/** The form, what it makes, and Create. `root` is the computer's projects folder. */
function useNewProject(root: string) {
  const { link, dialogs, navigation } = useShell();
  const [form, setForm] = useState(EMPTY);
  const { busy, run } = useBusy();
  const done = useDone(form !== EMPTY, busy, () => dialogs.notice(`The new project is still being made: it goes on. It will be in Projects, its folder under ${shortProjectPath(root)}.`));
  const create = async (): Promise<void> => {
    const problem = createProblem(form);
    if (problem) dialogs.notice(problem, 'error');
    else await run(() => createProject({ link, dialogs, navigation }, form, done));
  };
  const editing: Editing = { link, dialogs, form, update: setForm };
  return { editing, busy, create: () => void create() };
}

export function NewProjectView({ focused }: ViewProps): ReactNode {
  const root = useRoot();
  const { editing, busy, create } = useNewProject(root);
  const templates = useTemplates();
  const [side, setSide] = useState<'left' | 'right'>('left');
  const [selected, setSelected] = useState<string | null>(null);
  const rows = newRows(editing, { ...templates, busy, create });
  const all = rows.find((row) => row.key === selected)?.all;
  const onList = focused && side === 'left';
  const keys: KeyBinding[] = [
    { key: 'p', label: side === 'left' ? 'preview' : 'form', run: () => setSide(side === 'left' ? 'right' : 'left') },
    { key: 'ctrl+s', label: 'create', run: create },
  ];
  if (all && onList) keys.push({ key: 'a', label: 'select all', run: () => all(true) }, { key: 'n', label: 'select none', run: () => all(false) });
  useKeys(focused, keys);
  const open = (row: NewRow): void => {
    row.run?.();
  };
  const skips = (row: NewRow): boolean => !!row.heading || !!row.note;
  const problem = createProblem(editing.form);
  // Under the list, where it wraps: in the row of Create it was cut on a narrow screen.
  const left = (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <List items={rows} keyOf={(row) => row.key} row={listRow} skips={skips} focused={onList} selected={selected} onSelect={(row) => setSelected(row.key)} onOpen={open} />
      {problem ? <Message text={problem} /> : null}
    </box>
  );
  return <Split left={left} right={<Preview lines={previewLines(editing.form, root)} focused={focused && side === 'right'} />} side={side} ratio={0.55} onSide={setSide} />;
}
