// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The inputs of "Run workflow", as GitHub draws each type.
import type * as React from 'react';
import { Loading } from './states';
import type { DispatchField as DispatchFieldSpec, DispatchForm } from './types';

function FieldControl({ field, id, environments }: Readonly<{ field: DispatchFieldSpec; id: string; environments: string[] }>): React.ReactElement {
  if (field.type === 'choice') {
    return (
      <select id={id} data-input={field.name} defaultValue={field.default}>
        {(field.options || []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === 'environment' && environments.length) {
    // The empty choice is never the marked one (the legacy markup only marked a named default).
    return (
      <select id={id} data-input={field.name} defaultValue={field.default || undefined}>
        {field.required ? null : <option value=""></option>}
        {environments.map((e) => (
          <option key={e} value={e}>
            {e}
          </option>
        ))}
      </select>
    );
  }
  const numeric = field.type === 'number';
  return <input type={numeric ? 'number' : 'text'} id={id} data-input={field.name} defaultValue={field.default ?? ''} spellCheck={false} step={numeric ? 'any' : undefined} />;
}

/** One "Run workflow" field, as GitHub draws it for its type. */
export function DispatchField({ field, environments = [], error = '' }: Readonly<{ field: DispatchFieldSpec; environments?: string[]; error?: string }>): React.ReactElement {
  const id = `act-in-${field.name}`;
  const label = (
    <>
      {field.description || field.name}
      {field.required ? (
        <>
          {' '}
          <span className="act-required" title="Required">
            *
          </span>
        </>
      ) : null}
    </>
  );
  if (field.type === 'boolean') {
    return (
      <label className="act-check act-field--bool">
        <input type="checkbox" id={id} data-input={field.name} defaultChecked={field.default === 'true'} /> <span>{label}</span>
      </label>
    );
  }
  return (
    <label className="act-field">
      <span>{label}</span>
      <FieldControl field={field} id={id} environments={environments} />
      <span className="act-field-error" data-error-for={field.name} hidden={!error}>
        {error}
      </span>
    </label>
  );
}

export function DispatchFields({ form, errors = {} }: Readonly<{ form: DispatchForm | null; errors?: Record<string, string> }>): React.ReactElement {
  if (!form) return <Loading text="Reading the workflow's inputs…" />;
  if (form.error) return <div className="act-field-error">{form.error}</div>;
  if (!form.available)
    return (
      <div className="act-banner act-banner--warn">
        <span>{form.reason || 'This workflow cannot be run from here.'}</span>
      </div>
    );
  if (!form.fields.length) return <p className="act-subtle">This workflow takes no inputs.</p>;
  return (
    <>
      {form.fields.map((f) => (
        <DispatchField key={f.name} field={f} environments={form.environments || []} error={errors[f.name] ?? ''} />
      ))}
    </>
  );
}
