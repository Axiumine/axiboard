// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session settings form: the same markup,
// classes and behaviour. It is mounted by New Session, Resume Session (the
// dialogs, as a component over a FormModel) and by the schedule dialog through
// window.SessionConfigForm.mount(container, options), which renders at once
// and returns { getOverrides, getOptions }.
//
// The text, select and checkbox controls are uncontrolled, as the legacy ones
// were: the page's own markup carries their first value and the user's typing
// stays in the control; the form writes a value into one only for "Use folder
// default" and for a codex effort its model does not support.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { MouseEvent, ReactElement, RefObject } from 'react';
import { mountIsland } from '../../app/mount';
import { claudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { elementOf, isInput } from '../../ui/event-target';
import type { CodexModelAnswer } from '../../../common/ipc/types';
import { present } from '../../../common/present';
import type { Field } from '../../../../shared/src/session-config';
import { FormModel } from './form-model';
import type { FormHandle, FormOptions } from './form-model';

type CodexModelInfo = CodexModelAnswer;

/** What the catalog does to one effort row: levels the model lacks are disabled, and a note says why one went back to Default. */
interface EffortLimit {
  supported: ReadonlySet<string> | null;
  note: string;
  noteHidden: boolean;
}

let mounts = 0;

/** The next form number: one per form shown in the page, for unique datalist ids. */
export function nextFormUid(): number {
  return ++mounts;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const isSelect = (el: Control): el is HTMLSelectElement => el.localName === 'select';
const text = (value: unknown): string => {
  const sent: unknown = value ?? '';
  return String(sent);
};

export interface SessionConfigFormProps {
  model: FormModel;
  /** Makes the datalist ids of this form unique in the page. */
  uid: number;
  /** The element the form was mounted into, when it is not the React root's own (mount()). */
  host?: Element;
  /** A line under the permissions: where a change of them goes. */
  permissionsNote?: string | undefined;
}

type Selects = RefObject<Map<string, HTMLSelectElement>>;
type EffortRow = Readonly<{ select: HTMLSelectElement; before: EffortLimit | undefined }>;

/** The effort levels a model takes; null when the catalog does not say, and every level stays. */
const effortsOf = (info: CodexModelInfo | undefined) => (info?.efforts?.length ? new Set<string>(info.efforts) : null);

/** An effort row against the levels of the chosen model; a level it lacks goes back to Default. */
function limitEffort(model: FormModel, field: Field, { select, before }: EffortRow, info: CodexModelInfo | undefined): EffortLimit {
  const supported = effortsOf(info);
  const limit: EffortLimit = { supported, note: before?.note ?? '', noteHidden: true };
  const current = model.values[field.key];
  if (!supported || !current || supported.has(text(current))) return limit;
  const label = select.selectedOptions[0]?.textContent || text(current);
  model.saved[field.key] = '';
  model.values[field.key] = '';
  select.value = '';
  model.changed();
  limit.note = `${info?.slug} does not support ${label}, so this is back to Default`;
  limit.noteHidden = false;
  return limit;
}

/** Whether the form is still on the page: what answers late then fills nothing. */
function useAlive(): RefObject<boolean> {
  const alive = useRef(false);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

/** The model's catalog and what it does to the effort rows, and the model's suggestions. */
function useCodexEfforts(model: FormModel, host: Element | undefined, selects: Selects) {
  const [catalogOptions, setCatalogOptions] = useState<CodexModelInfo[]>([]);
  const [limits, setLimits] = useState<Record<string, EffortLimit>>({});
  const alive = useAlive();
  const requested = useRef(false);
  const catalog = useRef<Map<unknown, CodexModelInfo> | null>(null);
  const limitsRef = useRef(limits);
  limitsRef.current = limits;

  const catalogField = model.fields.find((f) => f.catalog === 'codex');
  const effortFields = model.fields.filter((f) => f.modelField);

  // Codex's reasoning efforts depend on the model, and a scheduled run starts
  // with nobody watching. So levels the chosen model does not support are
  // disabled, and a selection it does not support goes back to Default with a
  // note saying why. Without the catalog (codex never fetched it), or for a
  // model it does not list, every level stays available.
  const restrict = (byModel: Map<unknown, CodexModelInfo>): void => {
    const next: Record<string, EffortLimit> = { ...limitsRef.current };
    for (const field of effortFields) {
      const select = selects.current.get(field.key);
      if (!select) continue;
      const info = byModel.get(model.values[present(field.modelField, 'modelField')]);
      next[field.key] = limitEffort(model, field, { select, before: next[field.key] }, info);
    }
    limitsRef.current = next;
    setLimits(next);
  };

  useLayoutEffect(() => {
    const api = window.api as Window['api'] | undefined;
    if (requested.current || !catalogField || !effortFields.length || !api?.getCodexModels) return;
    requested.current = true;
    void Promise.resolve(api.getCodexModels())
      .then((models) => {
        if (!alive.current || (host && !host.isConnected) || !Array.isArray(models) || !models.length) return;
        catalog.current = new Map(models.map((m) => [m.slug, m]));
        setCatalogOptions(models.filter((m) => m.visible));
        restrict(catalog.current);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the catalog is asked once, when the form is first on the page: the fields and the host are those it was mounted with
  }, []);

  return { catalog, catalogField, effortFields, catalogOptions, limits, restrict };
}

type Efforts = ReturnType<typeof useCodexEfforts>;

/** What a row is drawn from: the form, its accounts, the catalog and the row's handlers. */
interface Rows {
  model: FormModel;
  uid: number;
  accounts: ReadonlyArray<{ id: string; label: string }>;
  efforts: Efforts;
  setControl: (field: Field) => (el: Control | null) => void;
  onInput: (field: Field) => (e: { currentTarget: Control }) => void;
  onRowClick: (field: Field) => (e: MouseEvent<HTMLElement>) => void;
}

/** The controls of the rows, and what typing in them and clicking their rows does. */
function useControls(model: FormModel, efforts: Efforts, selects: Selects) {
  const controls = useRef(new Map<string, Control>());
  const { catalog, catalogField, effortFields, restrict } = efforts;

  const setControl =
    (field: Field) =>
    (el: Control | null): void => {
      if (el) controls.current.set(field.key, el);
      else controls.current.delete(field.key);
      if (el && isSelect(el)) selects.current.set(field.key, el);
      else if (!el) selects.current.delete(field.key);
    };

  const onInput =
    (field: Field) =>
    (e: { currentTarget: Control }): void => {
      const el = e.currentTarget;
      model.input(field, field.type === 'boolean' && isInput(el) ? el.checked : el.value);
      if (catalog.current && (field === catalogField || effortFields.includes(field))) restrict(catalog.current);
    };

  /** "Use folder default": the row's value is the folder's again. */
  const forget = (field: Field): void => {
    model.forget(field);
    // The permission grid is drawn from the values; every other row has its control.
    if (field.type !== 'permission') {
      const input = present(controls.current.get(field.key), field.key);
      if (field.type === 'boolean' && isInput(input)) input.checked = !!model.values[field.key];
      else input.value = text(model.values[field.key]);
    }
    model.changed();
  };

  const onRowClick =
    (field: Field) =>
    (e: MouseEvent<HTMLElement>): void => {
      const target = present(elementOf(e.target), 'clicked element');
      if (target.closest('.session-config-reset')) forget(field);
      else {
        const button = target.closest<HTMLElement>('[data-permission]');
        if (button) model.pickPermission(present(button.dataset.permission, 'data-permission'));
      }
      // "Use folder default" changes the model without an input event.
      if (catalog.current && field === catalogField) restrict(catalog.current);
    };

  return { setControl, onInput, onRowClick };
}

function permissionButtons(model: FormModel, field: Field): ReactElement[] {
  const skip = !!model.values.dangerouslySkipPermissions;
  const buttons = (field.choices || []).map((c) => (
    <button key={String(c.value)} type="button" className={`permission-option${!skip && model.values[field.key] === c.value ? ' selected' : ''}`} data-permission={c.value ?? ''}>
      <span className="perm-name">{c.label}</span>
      <span className="perm-desc">{c.desc}</span>
    </button>
  ));
  buttons.push(
    <button key="dangerous-skip" type="button" className={`permission-option dangerous${skip ? ' selected' : ''}`} data-permission="dangerous-skip">
      <span className="perm-name">Dangerous Skip</span>
      <span className="perm-desc">Skip all permission prompts</span>
    </button>,
  );
  return buttons;
}

function accountsControl(rows: Rows, field: Field): ReactElement {
  const value = rows.model.initial[field.key];
  return (
    <select className="settings-select" data-config-input="" ref={rows.setControl(field)} defaultValue={text(value)} aria-label={text(field.label)} onInput={rows.onInput(field)}>
      <option value="">Automatic</option>
      {rows.accounts.map((account) => (
        <option key={account.id} value={account.id}>
          {account.label}
        </option>
      ))}
      {value && !rows.accounts.some((account) => account.id === value) ? <option value={text(value)}>{text(value)}</option> : null}
    </select>
  );
}

function selectControl(rows: Rows, field: Field): ReactElement {
  const limit = rows.efforts.limits[field.key];
  return (
    <select className="settings-select" data-config-input="" ref={rows.setControl(field)} defaultValue={text(rows.model.initial[field.key])} aria-label={text(field.label)} onInput={rows.onInput(field)}>
      {(field.choices || []).map((c) => (
        <option key={String(c.value)} value={text(c.value)} disabled={!!limit?.supported && text(c.value) !== '' && !limit.supported.has(text(c.value))}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

/** A text field; suggestions offer known names without limiting the field to them. */
function textControl(rows: Rows, field: Field): ReactElement {
  const listId = `session-config-${rows.uid}-${field.key}`;
  const suggest = field.suggestions || field.catalog;
  return (
    <>
      <input type="text" className="settings-input" data-config-input="" ref={rows.setControl(field)} aria-label={text(field.label)} placeholder={field.placeholder || ''} defaultValue={text(rows.model.initial[field.key])} list={suggest ? listId : undefined} onInput={rows.onInput(field)} />
      {suggest ? (
        <datalist id={listId}>
          {field.catalog ? null : present(field.suggestions, 'suggestions').map((name) => <option key={name} value={name}></option>)}
          {field.catalog
            ? rows.efforts.catalogOptions.map((m) => (
                <option key={m.slug} value={m.slug}>
                  {m.label}
                </option>
              ))
            : null}
        </datalist>
      ) : null}
    </>
  );
}

function control(rows: Rows, field: Field): ReactElement {
  const value = rows.model.initial[field.key];
  if (field.type === 'permission') return <div className="permission-grid">{permissionButtons(rows.model, field)}</div>;
  if (field.type === 'boolean') {
    return (
      <label className="settings-toggle">
        <input type="checkbox" data-config-input="" ref={rows.setControl(field)} defaultChecked={!!value} aria-label={text(field.label)} onInput={rows.onInput(field)} />
        <span className="settings-toggle-slider"></span>
      </label>
    );
  }
  if (field.accounts) return accountsControl(rows, field);
  if (field.type === 'select') return selectControl(rows, field);
  if (field.type === 'textarea') {
    return <textarea className="settings-input" rows={3} data-config-input="" ref={rows.setControl(field)} defaultValue={text(value)} aria-label={text(field.label)} onInput={rows.onInput(field)} />;
  }
  return textControl(rows, field);
}

function fieldRow(rows: Rows, field: Field): ReactElement {
  const { model } = rows;
  const limit = rows.efforts.limits[field.key];
  return (
    <div key={field.key} className={`settings-field${field.wide || field.type === 'permission' ? ' settings-field-wide' : ''}`} data-config-field={field.key} onClick={rows.onRowClick(field)}>
      <div className="settings-field-info">
        <span className="settings-label">{text(field.label)}</span>
        {field.description ? <div className="settings-description">{field.description}</div> : null}
        {model.inherit ? (
          <div className="session-config-inheritance">
            {model.isCustom(field) ? (
              <button type="button" className="session-config-reset">
                Use folder default
              </button>
            ) : (
              <span>Folder default</span>
            )}
          </div>
        ) : null}
        {field.modelField ? (
          <div className="session-config-note" hidden={limit ? limit.noteHidden : true}>
            {limit?.note}
          </div>
        ) : null}
      </div>
      <div className="settings-field-control">{control(rows, field)}</div>
    </div>
  );
}

/** The settings that say what a session may do without asking. */
const PERMISSIONS: readonly string[] = ['permissionMode', 'codexSandbox', 'codexApproval', 'dangerouslySkipPermissions'];

export function SessionConfigForm({ model, uid, host, permissionsNote }: Readonly<SessionConfigFormProps>): ReactElement {
  useSyncExternalStore(model.subscribe, model.getVersion);
  const accounts = useValue(claudeAccounts);
  const [revealed, setRevealed] = useState(false);
  const selects = useRef(new Map<string, HTMLSelectElement>());
  const efforts = useCodexEfforts(model, host, selects);
  const rows: Rows = { model, uid, accounts, efforts, ...useControls(model, efforts, selects) };
  const row = (field: Field): ReactElement => fieldRow(rows, field);
  const shown = model.visible.filter((field) => !field.accounts || accounts.length > 1 || !!model.initial[field.key]);
  const last = permissionsNote ? shown.findLastIndex(({ key }) => PERMISSIONS.includes(key)) + 1 : 0;

  return (
    <>
      {shown.slice(0, last).map(row)}
      {last ? <div className="settings-description last-permissions">{permissionsNote}</div> : null}
      {shown.slice(last).map(row)}
      {model.tucked.length ? (
        <>
          {revealed ? null : (
            <button type="button" className="session-config-more-toggle" onClick={() => setRevealed(true)}>
              <span className="session-config-more-label">More options</span>
              <span className="session-config-more-names">{model.tucked.map((f) => f.label).join(', ')}</span>
            </button>
          )}
          <div className="session-config-more" hidden={!revealed}>
            {model.tucked.map(row)}
          </div>
        </>
      ) : null}
    </>
  );
}

/**
 * Fills `container` with the form and returns
 * what the caller reads back. Rendered before it returns, as the legacy
 * innerHTML was, because callers read the DOM right after.
 */
export function mountSessionConfigForm(container: HTMLElement, options: FormOptions): FormHandle {
  const uid = nextFormUid();
  const model = new FormModel(options);
  mountIsland(container, <SessionConfigForm key={uid} model={model} uid={uid} host={container} />, { sync: true });
  return { getOverrides: () => model.getOverrides(), getOptions: () => model.getOptions() };
}
