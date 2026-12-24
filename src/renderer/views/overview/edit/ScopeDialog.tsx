// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which projects the Overview being composed is for, asked when the edit begins and again from its bar; and the way back to
// the common Overview for a project that has its own.
import { useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { replacesUnreadable, type EditScope } from '../../../../../shared/src/overview/edit';
import { followCommon } from '../../../../../shared/src/overview/edit-save';
import { SCOPES, UNREADABLE } from '../../../../../shared/src/overview/edit-words';
import { ConfirmDestructive, FormDialog } from '../../../ui/FormDialog';
import { closeWith, layoutPort, type OpenEdit } from './open-edits';
import type { EditNow } from './use-edit';

const ORDER: readonly EditScope[] = ['all', 'project'];

/** What each choice does, for a project with an Overview of its own or without. */
const hintOf = (scope: EditScope, isOwn: boolean, project: string): string => {
  if (scope === 'project') return isOwn ? `${project} keeps its own Overview.` : `${project} gets its own Overview, and no longer follows the common one.`;
  return isOwn ? `The common Overview becomes this one, and ${project} follows it again.` : 'Every project without an Overview of its own shows it.';
};

type CommonProps = Readonly<{ open: OpenEdit; edit: EditNow; onStay: () => void }>;

/** Removes the project's own Overview, once the user said yes. */
function UseCommon({ open, edit, onStay }: CommonProps): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const { name, id } = open.project;
  const onResult = (isConfirmed: boolean): void => {
    if (!isConfirmed) {
      onStay();
      return;
    }
    void followCommon(layoutPort, id, edit.edit.base).then((result) => {
      if (result.state === 'saved') closeWith(open, result.shown);
      else setError(result.message);
    });
  };
  if (error !== null) return <FormDialog title="The project keeps its own Overview" singleButton primaryLabel="OK" onSubmit={onStay} onCancel={onStay}><p>{error}</p></FormDialog>;
  return <ConfirmDestructive message={`${name} will show the common Overview. Its own is removed, with what you changed in it now. This cannot be undone.`} onResult={onResult} />;
}

type ScopeDialogProps = Readonly<{
  open: OpenEdit;
  edit: EditNow;
  onChosen: (scope: EditScope) => void;
  onCancel: () => void;
}>;

export function ScopeDialog({ open, edit, onChosen, onCancel }: ScopeDialogProps): ReactElement {
  const [scope, setScope] = useState(edit.scope);
  const [isLeavingOwn, setLeavingOwn] = useState(false);
  const useCommon = useRef<HTMLButtonElement>(null);
  const { base } = edit.edit;
  if (isLeavingOwn) return <UseCommon open={open} edit={edit} onStay={() => { setLeavingOwn(false); }} />;
  return (
    <FormDialog
      title="Edit overview"
      primaryLabel="Continue"
      focusSelector="input:checked"
      // Enter is the dialog's wherever the focus is: on this button it must do what the button says.
      canSubmit={() => {
        if (document.activeElement !== useCommon.current) return true;
        setLeavingOwn(true);
        return false;
      }}
      onSubmit={() => { onChosen(scope); }}
      onCancel={onCancel}
    >
      <fieldset className="ov-e-scopes">
        <legend>What you compose is for</legend>
        {ORDER.map(one => (
          <label key={one} className="ov-e-scope">
            <input type="radio" name="overview-scope" value={one} checked={scope === one} onChange={() => { setScope(one); }} />
            <span className="ov-e-words">
              <span className="ov-e-name">{SCOPES[one]}</span>
              <span className="ov-e-hint">{hintOf(one, base.own, open.project.name)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {replacesUnreadable({ ...edit.edit, scope }) ? <p className="ov-e-warning" role="alert">{UNREADABLE[scope]}</p> : null}
      {base.own ? (
        <p className="ov-e-common">
          <button type="button" className="ws-btn ws-btn--sm" ref={useCommon} onClick={() => { setLeavingOwn(true); }}>Use the common overview</button>
          <span className="ov-e-hint">Removes the Overview of {open.project.name}.</span>
        </p>
      ) : null}
    </FormDialog>
  );
}
