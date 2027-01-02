// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// properties-parts.tsx — the controls of the properties panel.
import { useEffect, useState, type ReactElement } from 'react';

export function NumberField({ name, value, disabled, set }: Readonly<{ name: string; value: number; disabled: boolean; set: (value: number) => void }>): ReactElement {
  const [typed, setTyped] = useState(String(value));
  useEffect(() => setTyped(String(value)), [value]);
  const keep = (): void => {
    const number = Number(typed);
    if (typed.trim() && Number.isFinite(number) && number !== value) set(Math.round(number));
    else setTyped(String(value));
  };
  return (
    <label>
      {name}
      <input type="number" value={typed} disabled={disabled} onChange={(event) => setTyped(event.target.value)} onBlur={keep} onKeyDown={(event) => (event.key === 'Enter' ? keep() : undefined)} />
    </label>
  );
}

export function Swatches({ title, value, colors, css, set }: Readonly<{ title: string; value: string; colors: readonly string[]; css: (color: string) => string; set: (color: string) => void }>): ReactElement {
  return (
    <>
      <h4>{title}</h4>
      <div className="wb-swatches" role="radiogroup" aria-label={title}>
        {colors.map((color) => (
          <button key={color} type="button" role="radio" aria-checked={value === color} aria-label={color} title={color} className={color === 'none' ? 'is-none' : ''} style={{ background: css(color) }} onClick={() => set(color)} />
        ))}
      </div>
    </>
  );
}

export function Choices<T extends string | number>({ title, value, options, set }: Readonly<{ title: string; value: T; options: readonly (readonly [T, string])[]; set: (value: T) => void }>): ReactElement {
  return (
    <>
      <h4>{title}</h4>
      <div className="wb-choices" role="radiogroup" aria-label={title}>
        {options.map(([option, label]) => (
          <button key={option} type="button" role="radio" aria-checked={value === option} onClick={() => set(option)}>
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

export function Select({ title, value, options, set }: Readonly<{ title: string; value: string; options: readonly (readonly [string, string])[]; set: (value: string) => void }>): ReactElement {
  return (
    <>
      <h4>{title}</h4>
      <select value={value} aria-label={title} onChange={(event) => set(event.target.value)}>
        {options.map(([option, label]) => (
          <option key={option} value={option}>
            {label}
          </option>
        ))}
      </select>
    </>
  );
}
