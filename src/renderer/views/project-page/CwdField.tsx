// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Sessions start in" select, shared by the settings rows (the project's and each track's):
// the first option is the default, then the project's folders, then the current value when it is
// none of those. The callback gets the chosen folder, or null for the default.
import { useDrawState } from './draw';
import type { ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import { pathBasename } from '../projects/helpers';
import type { ShellProject } from './shell-state';

export interface CwdOption { value: string; label: string }

/** The options of the select: what the legacy buildCwdField put in it, in its order. */
export function cwdOptions(project: ShellProject, current: string | null | undefined, firstOptionLabel: string, extraOptions: CwdOption[] | null | undefined): CwdOption[] {
  const options: CwdOption[] = [{ value: '', label: firstOptionLabel }, ...(extraOptions || [])];
  for (const folder of project.folders || []) {
    if (!options.some(o => o.value === folder.path)) options.push({ value: folder.path, label: pathBasename(folder.path) });
  }
  if (current && !options.some(o => o.value === current)) options.push({ value: current, label: current });
  return options;
}

export interface CwdFieldProps {
  project: ShellProject;
  current: string | null | undefined;
  firstOptionLabel: string;
  extraOptions: CwdOption[] | null | undefined;
  onChange(cwd: string | null): void;
}

/** The label and the select (what the field element holds). */
export function CwdFieldParts({ project, current, firstOptionLabel, extraOptions, onChange }: CwdFieldProps): ReactElement {
  const [value, setValue] = useDrawState(current || '');
  const options = cwdOptions(project, current, firstOptionLabel, extraOptions);
  return (
    <>
      <label className="ws-label">Sessions start in</label>
      <select className="ws-select" value={value} onChange={e => { setValue(e.currentTarget.value); onChange(e.currentTarget.value || null); }}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </>
  );
}

/** The field inside a settings row. */
export function CwdField({ className = '', ...props }: CwdFieldProps & { className?: string }): ReactElement {
  return <div className={`ws-cwd${className ? ` ${className}` : ''}`}><CwdFieldParts {...props} /></div>;
}

/** The field as an element of its own (legacy buildCwdField): the `.ws-cwd` div is the root's container. */
export function buildCwdField(project: ShellProject, current: string | null | undefined, firstOptionLabel: string, extraOptions: CwdOption[] | null | undefined, onChange: (cwd: string | null) => void): HTMLElement {
  const field = document.createElement('div');
  field.className = 'ws-cwd';
  mountIsland(field, <CwdFieldParts project={project} current={current} firstOptionLabel={firstOptionLabel} extraOptions={extraOptions} onChange={onChange} />, { sync: true });
  return field;
}
