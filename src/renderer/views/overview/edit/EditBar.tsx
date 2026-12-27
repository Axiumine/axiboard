// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar over an Overview that is being composed: which projects it is for, undo and redo, and how it ends.
import type { ReactElement, ReactNode, RefObject } from 'react';
import { SCOPES } from '../../../../../shared/src/overview/edit-words';
import { platformIsMac } from '../../../terminal/platform';
import { Icon } from '../../../ui/Icon';
import { PICONS } from '../../../ui/icons';
import { EDIT_ICONS } from '../widget-icons';
import type { EditNow } from './use-edit';

type ToolProps = Readonly<{ label: string; keys: string; isOff: boolean; onPress: () => void; children: ReactNode }>;

/** It keeps the focus when there is nothing left to undo, so it is not `disabled`. */
function Tool({ label, keys, isOff, onPress, children }: ToolProps): ReactElement {
  return (
    <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" title={`${label} (${keys})`} aria-label={label} aria-disabled={isOff || undefined} onClick={onPress}>
      {children}
    </button>
  );
}

function History({ edit }: Readonly<{ edit: EditNow }>): ReactElement {
  const { past, future } = edit.edit;
  const mac = platformIsMac();
  return (
    <>
      <Tool label="Undo" keys={mac ? '⌘Z' : 'Ctrl+Z'} isOff={!past.length || edit.isSaving} onPress={edit.undo}>
        <Icon svg={EDIT_ICONS.undo} />
      </Tool>
      <Tool label="Redo" keys={mac ? '⇧⌘Z' : 'Ctrl+Shift+Z'} isOff={!future.length || edit.isSaving} onPress={edit.redo}>
        <Icon svg={EDIT_ICONS.redo} />
      </Tool>
    </>
  );
}

/** How the edit ends. Done pressed twice saves once: it is not `disabled` meanwhile, and keeps the focus. */
function End({ edit: { isSaving, cancel, save } }: Readonly<{ edit: EditNow }>): ReactElement {
  return (
    <span className="ov-e-end">
      <button type="button" className="ws-btn ws-btn--sm" onClick={cancel}>
        Cancel
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" aria-disabled={isSaving || undefined} aria-busy={isSaving || undefined} onClick={save}>
        {isSaving ? 'Saving…' : 'Done'}
      </button>
    </span>
  );
}

type EditBarProps = Readonly<{
  edit: EditNow;
  /** Opens the choice of the projects. */
  onScope: () => void;
  /** The button of the catalogue, where it has no room of its own beside the grid. */
  picker: { button: RefObject<HTMLButtonElement | null>; isOpen: boolean; onPress: () => void } | null;
  /** There is no room for the grid: the edit can only wait, or end. */
  isNarrow: boolean;
}>;

export function EditBar({ edit, onScope, picker, isNarrow }: EditBarProps): ReactElement {
  const { scope, error } = edit;
  return (
    <div className="ov-e-bar">
      <div className="ov-e-tools">
        <strong>Edit overview</strong>
        <button type="button" className="ws-btn ws-btn--sm" title="Which projects this Overview is for" aria-haspopup="dialog" onClick={onScope}>
          {SCOPES[scope]}
          <Icon svg={PICONS.chevronDown(11)} />
        </button>
        {isNarrow ? null : <History edit={edit} />}
        {picker ? (
          <button type="button" className="ws-btn ws-btn--sm" ref={picker.button} aria-expanded={picker.isOpen} onClick={picker.onPress}>
            <Icon svg={PICONS.plus(13)} />
            Add widgets
          </button>
        ) : null}
        <End edit={edit} />
      </div>
      {error ? (
        <p className="ov-e-error" role="alert">
          It could not be saved: {error}
        </p>
      ) : null}
    </div>
  );
}
