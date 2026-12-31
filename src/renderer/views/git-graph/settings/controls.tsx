// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The controls of the Git Graph settings drawer's panels (SettingsPanels.tsx draws them and re-exports them): a field,
// its select, text, number, checkbox and textarea, and a section.
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { present } from '../../../../common/present';

export interface SelectOption {
  value: string;
  label: string;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * A control's element. Drawn again (the drawer keeps its elements), it is put
 * back to what the draw says, as a new element would have been; and the user's
 * commit (the `change` event, not each keystroke) goes to `onChange`, the
 * handler of the last draw.
 */
function useControl<T extends Control>(sync: (el: T) => void, onChange?: (el: T) => void): RefObject<T | null> {
  const ref = useRef<T>(null);
  const latest = useRef(onChange);
  useLayoutEffect(() => {
    latest.current = onChange;
    sync(present(ref.current, 'control'));
  });
  useLayoutEffect(() => {
    // The control is drawn by the component that holds this ref: it is there once the layout effects run.
    const el = present(ref.current, 'control');
    const listener = () => {
      if (latest.current) latest.current(el);
    };
    el.addEventListener('change', listener);
    return () => {
      el.removeEventListener('change', listener);
    };
  }, []);
  return ref;
}

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
const putValue = (value: string) => (el: HTMLInputElement | HTMLTextAreaElement) => {
  if (el.value !== value) el.value = value;
};

/** A control's label, help text and the control itself. */
export function Field({ id, label, hint, children }: Readonly<{ id: string; label: string; hint?: string | undefined; children: ReactNode }>) {
  return (
    <div className="gg-settings-field">
      <label className="gg-settings-field-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? <div className="gg-field-hint">{hint}</div> : null}
    </div>
  );
}

export function SelectControl({ id, options, selected, onChange }: Readonly<{ id: string; options: readonly SelectOption[]; selected: string; onChange?: ((value: string) => void) | undefined }>) {
  // A value no option has shows the first option, as a new select does.
  const shown = options.some((o) => o.value === selected) || !options.length ? selected : present(options[0], 'first option').value;
  const ref = useControl<HTMLSelectElement>(
    (el) => {
      if (el.value !== shown) el.value = shown;
    },
    onChange && ((el) => onChange(el.value)),
  );
  return (
    <select ref={ref} id={id} className="gg-field-input" defaultValue={selected}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function TextControl({ id, value, placeholder, onChange }: Readonly<{ id: string; value?: string | number | null | undefined; placeholder?: string | undefined; onChange?: ((value: string) => void) | undefined }>) {
  const text = value == null ? '' : String(value);
  const ref = useControl<HTMLInputElement>(putValue(text), onChange && ((el) => onChange(el.value)));
  return <input ref={ref} type="text" id={id} className="gg-field-input" defaultValue={text} placeholder={placeholder || ''} autoComplete="off" spellCheck={false} />;
}

export function NumberControl({ id, value, min, onChange }: Readonly<{ id: string; value?: unknown; min?: number | undefined; onChange?: ((value: string) => void) | undefined }>) {
  const shown = isFiniteNumber(value) ? value : '';
  const ref = useControl<HTMLInputElement>(putValue(String(shown)), onChange && ((el) => onChange(el.value)));
  return <input ref={ref} type="number" id={id} className="gg-field-input gg-field-input-number" defaultValue={shown} min={min || 0} />;
}

/** The checkbox of a row: put back to `checked` at each draw, and `onChange` when the user toggles it. */
export function useCheckbox(checked: boolean, onChange?: (checked: boolean) => void): RefObject<HTMLInputElement | null> {
  return useControl<HTMLInputElement>(
    (el) => {
      if (el.checked !== checked) el.checked = checked;
    },
    onChange && ((el) => onChange(el.checked)),
  );
}

export function CheckboxRow({ id, label, checked, onChange }: Readonly<{ id: string; label: string; checked?: boolean | undefined; onChange?: ((checked: boolean) => void) | undefined }>) {
  const ref = useCheckbox(!!checked, onChange);
  return (
    <label className="gg-checkbox gg-settings-checkbox-row">
      <input ref={ref} type="checkbox" id={id} defaultChecked={!!checked} /> {label}
    </label>
  );
}

/**
 * The legacy template put the text between the tags as it was, so the HTML parser
 * dropped a first line break; React adds one back for a text that starts with
 * one: the text given is the one the parser would have kept.
 */
export function TextareaControl({ id, value, placeholder, onChange, textareaRef }: Readonly<{ id: string; value?: string | null | undefined; placeholder?: string | undefined; onChange?: ((value: string) => void) | undefined; textareaRef?: RefObject<HTMLTextAreaElement | null> }>) {
  const text = value ?? '';
  const shown = text.startsWith('\n') ? text.slice(1) : text;
  const own = useControl<HTMLTextAreaElement>(putValue(shown), onChange && ((el) => onChange(el.value)));
  return (
    <textarea
      ref={(el) => {
        own.current = el;
        if (textareaRef) textareaRef.current = el;
      }}
      id={id}
      className="gg-field-input"
      placeholder={placeholder || ''}
      defaultValue={shown}
    />
  );
}

export const Section = ({ title, children }: { title: string; children?: ReactNode }) => (
  <section className="gg-settings-section">
    <div className="gg-settings-title">{title}</div>
    {children}
  </section>
);

/** A checkbox row of a panel: its handler is there only when the panel's actions are. */
export function checkboxRows(act: object | null) {
  return (id: string, label: string, checked: boolean, onChange?: (checked: boolean) => void) => <CheckboxRow id={id} label={label} checked={checked} onChange={act ? onChange : undefined} />;
}
