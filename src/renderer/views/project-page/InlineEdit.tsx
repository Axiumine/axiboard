// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of a checkbox line, and the fields that edit or add one.
//
// Double-click editing for a checkbox line (legacy editItemInline): the text span becomes an
// input; Enter saves (by the entry's id through apply-plan-ops, or by line through edit-plan-item
// for a plan without ids), Escape or leaving the field puts the text back. Only
// the checkbox ever changes the tick. The span is React's, the field replaces it while it is
// open, and `editItemInline({ project, kind, item }, textEl, afterSave)` (the published name, called by
// the span's double-click) opens the field of the span it is given.
import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { TextField } from './form-bits';
import { own } from './tabs-calls';
import { changePlan } from './plan-model';
import type { PlanItem } from './plan-model';
import type { ShellProject } from './shell-state';
import { alertOnTarget } from '../../ui/overlay-target';

type AfterSave = (() => unknown) | undefined;
type StartEdit = (afterSave: AfterSave) => void;

/** The entry of the plan or of the todos a field edits. */
export interface EntryRef {
  project: ShellProject;
  kind: string;
  item: PlanItem;
}

/** The spans React drew, and how each opens its field: what `editItemInline` finds its span's owner by. */
const editors = new WeakMap<Element, StartEdit>();

/**
 * Open the field that edits `item`'s text in place of `textEl` (the text span of its row).
 * Nothing when the row already has one.
 */
export function editItemInline(_entry: EntryRef, textEl: Element, afterSave?: AfterSave): void {
  if (textEl.parentElement?.querySelector('.ws-todo-edit')) return;
  // The span knows its own entry: the field it opens is the one React drew for it.
  editors.get(textEl)?.(afterSave);
}

interface EditFieldProps {
  project: ShellProject;
  kind: string;
  item: PlanItem;
  /** Put the text span back (saved or not). */
  onClose: () => void;
  afterSave: AfterSave;
}

/** Takes the field away once, whichever comes first: `close` after a save, `restore` on Escape or on leaving the field. */
function useCloseOnce(onClose: () => void): { close: () => void; restore: () => void } {
  const finished = useRef(false);
  const close = (): void => {
    finished.current = true;
    flushSync(onClose);
  };
  const restore = (): void => {
    if (!finished.current) close();
  };
  return { close, restore };
}

function EditField({ project, kind, item, onClose, afterSave }: Readonly<EditFieldProps>): ReactElement {
  const input = useRef<HTMLInputElement | null>(null);
  const { close, restore } = useCloseOnce(onClose);
  const [saving, setSaving] = useState(false);
  const onKeyDown = async (e: KeyboardEvent<HTMLInputElement>): Promise<void> => {
    const field = e.currentTarget;
    if (e.key === 'Escape') {
      e.preventDefault();
      restore();
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const text = field.value.trim();
    if (!text || text === item.text) {
      restore();
      return;
    }
    setSaving(true);
    const error = item.id ? await changePlan(project, [{ op: 'set_text', id: item.id, text }]) : (await window.api.editPlanItem(project.id, kind, item.line, text))?.error;
    if (error) {
      alertOnTarget(error);
      flushSync(() => setSaving(false));
      input.current?.focus();
      return;
    }
    item.text = text;
    close();
    afterSave?.();
  };
  return (
    <TextField
      ref={input}
      className="ws-input ws-todo-edit"
      noSpellcheck
      text={item.text}
      grab
      disabled={saving}
      onKeyDown={(e) => {
        void onKeyDown(e);
      }}
      onClick={(e) => e.stopPropagation()}
      onBlurNative={(e) => {
        if (!(e.currentTarget instanceof HTMLInputElement && e.currentTarget.disabled)) restore();
      }}
    />
  );
}

interface EditableTextProps {
  project: ShellProject;
  kind: string;
  item: PlanItem;
  /** Run after a save through the span's double-click (the page keeps its own copy of the file in step); a span with no double-click has none. */
  afterSave?: () => unknown;
  /** The span's class (a phase's title has its own). */
  className?: string;
  /** No double-click edit: the plan is read only, or the row opens its field otherwise (a phase's Rename). */
  noDoubleClick?: boolean;
}

/** The text of a checkbox line: a span, which a double-click turns into its field. */
export function EditableText({ project, kind, item, afterSave, className = 'ws-todo-text', noDoubleClick = false }: Readonly<EditableTextProps>): ReactElement {
  const span = useRef<HTMLSpanElement | null>(null);
  const [editing, setEditing] = useState<{ afterSave: AfterSave } | null>(null);
  useLayoutEffect(() => {
    const node = span.current;
    if (!node) return undefined;
    // Drawn at once: a menu's Edit or Rename opens the field outside a React event.
    editors.set(node, (after) => flushSync(() => setEditing({ afterSave: after })));
    return () => {
      editors.delete(node);
    };
  });
  if (editing) {
    return <EditField project={project} kind={kind} item={item} afterSave={editing.afterSave} onClose={() => setEditing(null)} />;
  }
  return (
    <span ref={span} className={className} title={noDoubleClick ? undefined : 'Double-click to edit'} onDoubleClick={noDoubleClick ? undefined : (e) => own.editItemInline({ project, kind, item }, e.currentTarget, afterSave)}>
      {item.text}
    </span>
  );
}

interface TodoInputProps {
  /** Enter on a non-empty text: save it; `release` makes the field editable again. */
  onSubmit: (text: string, release: () => void) => unknown;
  onCancel: () => void;
  placeholder?: string;
}

/** The field that adds a todo ("What needs doing?"): Escape takes it away, Enter on a text saves it. */
export function TodoInput({ onSubmit, onCancel, placeholder = 'What needs doing?' }: Readonly<TodoInputProps>): ReactElement {
  const [disabled, setDisabled] = useState(false);
  return (
    <TextField
      className="ws-input ws-todo-input"
      placeholder={placeholder}
      grab
      disabled={disabled}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          onCancel();
          return;
        }
        if (e.key !== 'Enter') return;
        const text = e.currentTarget.value.trim();
        if (!text) return;
        setDisabled(true);
        void onSubmit(text, () => flushSync(() => setDisabled(false)));
      }}
    />
  );
}
