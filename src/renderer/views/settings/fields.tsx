// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Settings page's form (SettingsForm.tsx): a field with its
// note, notice and "Use global default" box, a CLI's row, a switch, and the
// values of the page they read.
import * as React from 'react';
import { FieldNote as SavedNote } from './FieldNote';
import type { FieldState } from './field-state';
import type { FormData, Harness, valuesOf } from './SettingsForm';
import { present } from '../../../common/present';

type Ctx = ReturnType<typeof valuesOf> & { d: FormData; fields: FieldState };
export const FormContext = React.createContext<Ctx | null>(null);
export const useCtx = () => present(React.useContext(FormContext), 'settings of the form');

/** A select whose option `value` carries `selected` as the legacy markup did (only when it matches). */
export const selectedValue = (values: string[], value: unknown) => values.find((v) => v === value);

/** The permissions, whose global value is the last one chosen at a start (dialogs/last-permissions.ts). */
const LAST_CHOICE: readonly string[] = ['permissionMode', 'codexSandbox', 'codexApproval'];

function UseGlobal({ field }: Readonly<{ field: string }>) {
  const { d, usesGlobal } = useCtx();
  if (!d.isProject) return null;
  return (
    <label className="settings-use-global">
      <input type="checkbox" data-field={field} className="use-global-cb" defaultChecked={usesGlobal(field)} />
      {LAST_CHOICE.includes(field) ? ' Use my last choice' : ' Use global default'}
    </label>
  );
}

export function FieldNote({ slot }: Readonly<{ slot: string }>) {
  return <SavedNote fields={useCtx().fields} slot={slot} />;
}

/** The notice under a field's description. */
export function FieldNotice({ slot }: Readonly<{ slot: string }>) {
  const { fields } = useCtx();
  const text = React.useSyncExternalStore(fields.subscribe, () => fields.noticeOf(slot));
  return text === undefined ? null : <div className="settings-notice">{text}</div>;
}

/** A field with the "Use global default" box of a folder's page. `slot` names where its note and notice go (the setting's key); `whyOff`: it is not for this computer yet. */
export function Field({ name, slot, label, wide, description, whyOff, children }: Readonly<{ name?: string; slot?: string; label: string; wide?: boolean; description: React.ReactNode; whyOff?: unknown; children: React.ReactNode }>) {
  const where = slot ?? name ?? label;
  return (
    <div className={`settings-field${wide ? ' settings-field-wide' : ''}`}>
      <div className="settings-field-info">
        {name !== undefined ? (
          <div className="settings-field-header">
            <span className="settings-label">{label}</span>
            <FieldNote slot={where} />
            <UseGlobal field={name} />
          </div>
        ) : (
          <>
            <span className="settings-label">{label}</span>
            <FieldNote slot={where} />
          </>
        )}
        <div className="settings-description">{description}</div>
        {typeof whyOff === 'string' && <div className="settings-notice">{whyOff}</div>}
        <FieldNotice slot={where} />
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

/** A CLI's row: when it is the last one on, its toggle is locked and its description says so (the description it had stays in data-original-text, as the legacy page kept it). */
export function HarnessRow({ harness }: Readonly<{ harness: Harness }>) {
  const { fields } = useCtx();
  const locked = React.useSyncExternalStore(fields.subscribe, () => fields.isLocked(harness.id));
  const original = `Scan for <code>${harness.id}</code> sessions, show them, and offer it when starting one`;
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{harness.label}</span>
        <FieldNote slot={`harness:${harness.id}`} />
        {locked ? (
          <div className="settings-description" data-original-text={original}>
            Kept on — at least one CLI must stay enabled
          </div>
        ) : (
          <div className="settings-description">
            Scan for <code>{harness.id}</code> sessions, show them, and offer it when starting one
          </div>
        )}
        <FieldNotice slot={`harness:${harness.id}`} />
      </div>
      <div className="settings-field-control">
        <Toggle className="sv-harness-toggle" on={harness.enabled} disabled={locked} data={{ 'data-harness': harness.id }} />
      </div>
    </div>
  );
}

export function Toggle({ id, on, disabled, className, data }: Readonly<{ id?: string; on: boolean; disabled?: boolean; className?: string; data?: Record<string, string> }>) {
  return (
    <label className="settings-toggle">
      <input type="checkbox" id={id} className={className} defaultChecked={on} disabled={disabled} {...data} />
      <span className="settings-toggle-slider"></span>
    </label>
  );
}
