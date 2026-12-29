// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Composing an Overview: which widgets, where and how large, for this project or for all of them.
import { CATALOG, WIDGET_IDS } from '@axiboard/shared/overview/catalog';
import { isChanged, itemsFrom, nudgeWidget, redo, startEdit, step, stretchWidget, undo, type Direction, type Edit, type Items } from '@axiboard/shared/overview/edit';
import { addedText, editName, placeText, removedText, scopeHint, SCOPES, sizeText, startedText, START_NAMES, titleOf, UNREADABLE } from '@axiboard/shared/overview/edit-words';
import { addWidget, byPlace, removeWidget } from '@axiboard/shared/overview/layout';
import type { Placed } from '@axiboard/shared/overview/types';
import type { OverviewLayoutDto } from '@axiboard/shared/remote/dto-overview';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useMayLeave, useShell, useUnsaved, type Shell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { Message } from '../../ui/state';
import { projectName } from '../factory/consents';
import { follow, save, type Saving } from './edit-save';

export interface EditProps {
  readonly projectId: string;
  readonly found: OverviewLayoutDto;
  readonly focused: boolean;
  readonly onClose: () => void;
}

/** The widgets after a change, as a step that can be undone. */
const stepped = (edit: Edit, items: Items, text: string, id: string | null): Edit => step(edit, items, { text, id });

async function add({ dialogs }: Shell, { edit, set, select }: Editing): Promise<void> {
  const free = WIDGET_IDS.filter((id) => !edit.items.some((item) => item.id === id));
  const id = await dialogs.pick({ title: 'Add a widget', choices: free.map((one) => ({ id: one, title: CATALOG[one].title, detail: CATALOG[one].about })) });
  if (id === null) return;
  const items = addWidget(edit.items, id);
  const added = items.find((item) => item.id === id);
  if (added) set(stepped(edit, items, addedText(added), id));
  select(id);
}

async function startFrom({ dialogs }: Shell, { edit, set }: Editing): Promise<void> {
  const picked = await dialogs.pick({ title: 'Start from', choices: START_NAMES.map(([id, title]) => ({ id, title })) });
  const from = START_NAMES.find(([id]) => id === picked)?.[0];
  if (!from) return;
  const items = itemsFrom(from);
  set(stepped(edit, items, startedText(from, items.length), null));
}

interface Editing {
  readonly edit: Edit;
  readonly set: (edit: Edit) => void;
  readonly selected: Placed | undefined;
  readonly select: (id: string) => void;
}

/** The keys that move and size the widget under the cursor. */
function widgetKeys({ edit, set, selected }: Editing): KeyBinding[] {
  if (!selected) return [];
  const { id, w, h } = selected;
  const nudge = (to: Direction) => (): void => {
    const items = nudgeWidget(edit.items, id, to);
    const moved = items.find((item) => item.id === id);
    if (moved) set(stepped(edit, items, `${titleOf(id)}, ${placeText(moved)}`, id));
  };
  const size = (dw: number, dh: number) => (): void => {
    const items = stretchWidget(edit.items, id, w + dw, h + dh);
    const sized = items.find((item) => item.id === id);
    if (sized) set(stepped(edit, items, `${titleOf(id)}, ${sizeText(sized)}`, id));
  };
  return [
    { key: 'shift+up', label: 'move', run: nudge('up') },
    { key: 'shift+down', label: 'move', run: nudge('down') },
    { key: 'shift+left', run: nudge('left') },
    { key: 'shift+right', run: nudge('right') },
    { key: 'w', label: 'wider', run: size(1, 0) },
    { key: 'shift+w', label: 'narrower', run: size(-1, 0) },
    { key: 't', label: 'taller', run: size(0, 1) },
    { key: 'shift+t', label: 'shorter', run: size(0, -1) },
    { key: 'd', label: 'remove', run: () => set(stepped(edit, removeWidget(edit.items, id), removedText(id), null)) },
  ];
}

interface Leaving {
  readonly saving: Saving;
  readonly mayLeave: (go: () => void) => void;
}

function editKeys(shell: Shell, { saving, mayLeave }: Leaving, editing: Editing): KeyBinding[] {
  const { edit, set } = editing;
  const run = (work: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, work);
  return [
    ...widgetKeys(editing),
    { key: 'a', label: 'add', run: run(() => add(shell, editing)) },
    { key: 'b', label: 'start from', run: run(() => startFrom(shell, editing)) },
    { key: 's', label: 'scope', run: () => set({ ...edit, scope: edit.scope === 'all' ? 'project' : 'all' }) },
    { key: 'u', label: 'undo', run: () => set(undo(edit)) },
    { key: 'y', label: 'redo', run: () => set(redo(edit)) },
    ...(edit.base.own ? [{ key: 'f', label: 'follow common', run: run(() => follow(shell, saving)) }] : []),
    { key: 'ctrl+s', label: 'save', run: run(() => save(shell, saving)) },
    { key: 'escape', label: 'close', run: () => mayLeave(saving.onClose) },
  ];
}

export function EditScreen({ projectId, found, focused, onClose }: EditProps): ReactNode {
  const shell = useShell();
  const [edit, set] = useState(() => startEdit(found));
  const [id, select] = useState<string | null>(null);
  const items = edit.items.toSorted(byPlace);
  const selected = items.find((item) => item.id === id) ?? items[0];
  useUnsaved(isChanged(edit) ? `the changes you made to ${editName(edit.scope, 'this project')}` : null);
  const mayLeave = useMayLeave();
  const saving = { projectId, edit, set, onClose, name: () => projectName(shell, projectId) };
  useKeys(focused, editKeys(shell, { saving, mayLeave }, { edit, set, selected, select }));
  const said = edit.past.at(-1)?.text;
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text={`Edit overview · ${SCOPES[edit.scope]}${isChanged(edit) ? ' · not saved' : ''}`} tone="accent" />
      <Message text={scopeHint(edit.scope, edit.base.own, 'This project')} />
      {edit.base.unreadable || edit.base.common.unreadable ? <Message text={UNREADABLE[edit.scope]} tone="warning" /> : null}
      <List items={items} keyOf={(item) => item.id} row={(item) => ({ title: titleOf(item.id), detail: `${placeText(item)} · ${sizeText(item)}` })} selected={selected?.id ?? null} onSelect={(item) => select(item.id)} focused={focused} empty="No widgets: press a to add one, b to start from a layout." />
      {said ? <Message text={said} /> : null}
    </box>
  );
}
