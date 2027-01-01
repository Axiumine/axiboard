// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of a search: what to find, what to put in its place, and which files.
import type { ReactNode } from 'react';
import type { SearchForm } from '@axiboard/shared/file-search';
import { TextField, useTheme } from '../../ui/kit';

export type SearchField = 'query' | 'replace' | 'include' | 'exclude';

export const TOGGLES = [
  { key: 'alt+c', option: 'matchCase', label: 'Aa' },
  { key: 'alt+w', option: 'wholeWord', label: 'word' },
  { key: 'alt+r', option: 'isRegex', label: '.*' },
  { key: 'alt+p', option: 'preserveCase', label: 'AB' },
  { key: 'alt+i', option: 'includeIgnored', label: 'ignored' },
] as const;

const LABELS: Readonly<Record<SearchField, string>> = { query: 'Search ', replace: 'Replace', include: 'Include', exclude: 'Exclude' };

interface FieldsProps {
  readonly form: SearchForm;
  readonly set: (change: Partial<SearchForm>) => void;
  readonly fields: readonly SearchField[];
  /** The field that is written in; null while the results have the keyboard. */
  readonly at: SearchField | null;
}

function Toggles({ form, set }: Pick<FieldsProps, 'form' | 'set'>): ReactNode {
  const theme = useTheme();
  return TOGGLES.map(({ option, label }) => (
    <text key={option} flexShrink={0} fg={form[option] ? theme.accent : theme.muted} onMouseDown={() => set({ [option]: !form[option] })}>
      {form[option] ? `[${label}] ` : ` ${label}  `}
    </text>
  ));
}

export function SearchFields({ form, set, fields, at }: FieldsProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      {fields.map((field) => (
        <box key={field} flexDirection="row">
          <text fg={at === field ? theme.accent : theme.muted} flexShrink={0}>{`${LABELS[field]} `}</text>
          <TextField value={form[field]} onChange={(value) => set({ [field]: value })} focused={at === field} />
          {field === 'query' ? <Toggles form={form} set={set} /> : null}
        </box>
      ))}
    </box>
  );
}
