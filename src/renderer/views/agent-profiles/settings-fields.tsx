// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of an agent's settings, drawn as those of the Settings page. Each is saved as it is changed: a choice at
// once, a text when the field is left or Enter is pressed.
import { useEffect, useId, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

export function Field({ label, text, wide, children }: Readonly<{ label: string; text?: string; wide?: boolean; children: ReactNode }>): ReactElement {
  return (
    <div className={`settings-field${wide ? ' settings-field-wide' : ''}`}>
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        {text ? <div className="settings-description">{text}</div> : null}
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

export function Group({ title, children }: Readonly<{ title: string; children: ReactNode }>): ReactElement {
  return (
    <section className="settings-section">
      <div className="settings-section-title">{title}</div>
      {children}
    </section>
  );
}

interface TextProps {
  label: string;
  value: string;
  placeholder?: string;
  maxLength?: number;
  /** Known values, offered without limiting the field to them. */
  suggestions?: readonly string[];
  /** false when the value was refused: the field shows the saved one again. */
  onSave: (value: string) => Promise<boolean>;
}

export function TextSetting({ label, value, placeholder, maxLength, suggestions, onSave }: Readonly<TextProps>): ReactElement {
  const list = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = (): void => {
    if (text === value) return;
    void onSave(text).then((isSaved) => {
      if (!isSaved) setText(value);
    });
  };
  return (
    <>
      <input
        type="text"
        className="settings-input"
        aria-label={label}
        value={text}
        placeholder={placeholder}
        maxLength={maxLength}
        list={suggestions?.length ? list : undefined}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save();
        }}
      />
      {suggestions?.length ? (
        <datalist id={list}>
          {suggestions.map((one) => (
            <option key={one} value={one} />
          ))}
        </datalist>
      ) : null}
    </>
  );
}

export interface Option {
  value: string;
  label: string;
}

export function SelectSetting({ label, value, options, onSave }: Readonly<{ label: string; value: string; options: readonly Option[]; onSave: (value: string) => void }>): ReactElement {
  return (
    <select className="settings-select" aria-label={label} value={value} onChange={(event) => onSave(event.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function Toggle({ label, isOn, onSave }: Readonly<{ label: string; isOn: boolean; onSave: (isOn: boolean) => void }>): ReactElement {
  return (
    <label className="settings-toggle">
      <input type="checkbox" aria-label={label} checked={isOn} onChange={(event) => onSave(event.target.checked)} />
      <span className="settings-toggle-slider" />
    </label>
  );
}
