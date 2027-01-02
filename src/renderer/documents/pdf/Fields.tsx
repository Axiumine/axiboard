// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of a form, as inputs laid over where they are drawn on the page.
import type { ReactElement } from 'react';
import type { FormField, PageLayout } from '@embedpdf/engine';
import { fill } from './edits';
import { percent } from './geometry';
import type { FieldValue, FormSnapshot, Store, Widget } from './state';

interface FieldProps {
  field: FormField;
  widget: Widget;
  disabled: boolean;
  onValue: (value: FieldValue) => void;
}

const objectOf = (widget: Widget): number => (widget.ref.kind === 'objectNumber' ? widget.ref.objectNumber : 0);

function Toggle({ field, widget, disabled, onValue }: Readonly<FieldProps>): ReactElement | null {
  if (field.kind !== 'checkbox' && field.kind !== 'radio') return null;
  const own = field.widgets.find((one) => one.objectNumber === objectOf(widget));
  const radio = field.kind === 'radio';
  return <input type={radio ? 'radio' : 'checkbox'} aria-label={field.alternateName ?? field.name} checked={own?.checked ?? false} disabled={disabled} onChange={(event) => onValue(radio ? { value: own?.onState ?? '' } : { checked: event.target.checked })} />;
}

function Choice({ field, disabled, onValue }: Readonly<FieldProps>): ReactElement | null {
  if (field.kind !== 'combobox' && field.kind !== 'listbox') return null;
  const multiple = field.kind === 'listbox';
  const chosen = field.kind === 'combobox' ? field.value : field.selectedValues;
  return (
    <select multiple={multiple} aria-label={field.alternateName ?? field.name} value={chosen} disabled={disabled} onChange={(event) => onValue(multiple ? { selectedValues: [...event.target.selectedOptions].map((option) => option.value) } : { value: event.target.value })}>
      {field.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/** Written when the field is left, not at every key. */
function Text({ field, disabled, onValue }: Readonly<FieldProps>): ReactElement | null {
  if (field.kind !== 'text') return null;
  const shared = {
    key: field.value,
    defaultValue: field.value,
    disabled,
    maxLength: field.maxLength ?? undefined,
    'aria-label': field.alternateName ?? field.name,
    onBlur: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.target.value !== field.value) onValue({ value: event.target.value });
    },
  };
  return field.multiline ? <textarea {...shared} /> : <input type={field.password ? 'password' : 'text'} {...shared} />;
}

function Field(props: Readonly<FieldProps>): ReactElement {
  return (
    <>
      <Text {...props} />
      <Toggle {...props} />
      <Choice {...props} />
    </>
  );
}

const INPUTS: ReadonlySet<string> = new Set(['text', 'checkbox', 'radio', 'combobox', 'listbox']);

export function Fields({ store, page, forms, allowed }: Readonly<{ store: Store; page: PageLayout; forms: FormSnapshot; allowed: boolean }>): ReactElement {
  const onPage = forms.widgets.filter((widget) => widget.page.objectNumber === page.ref.objectNumber);
  return (
    <>
      {onPage.map((widget) => {
        const field = forms.fields.find((one) => one.widgets.some((own) => own.objectNumber === objectOf(widget)));
        if (!field || !INPUTS.has(field.kind) || widget.hidden) return null;
        return (
          <div key={objectOf(widget)} className="pdf-field" style={percent(widget.rect, page.size)} onPointerDown={(event) => event.stopPropagation()}>
            <Field field={field} widget={widget} disabled={!allowed || field.readOnly} onValue={(value) => void fill(store, field.ref, value)} />
          </div>
        );
      })}
    </>
  );
}
