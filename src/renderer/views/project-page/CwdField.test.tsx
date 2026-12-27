// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Sessions start in" select: its options (the default first, the project's folders, the current value when it is none
// of those), the callback on a change, and the element form the legacy builder gave.
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { CwdField, buildCwdField, cwdOptions } from './CwdField';
import type { ShellProject } from './shell-state';
import { pickOf } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({
  id: 'p1',
  name: 'Alpha',
  root: '/demo/alpha',
  folders: [
    { path: '/demo/alpha', mode: 'direct' },
    { path: '/demo/beta', mode: 'direct' },
  ],
});

describe('cwdOptions', () => {
  test('the default first, then the extras, then each folder once', () => {
    const options = cwdOptions(project, null, 'Project folder', [{ value: '/demo/alpha', label: 'Alpha (main)' }]);
    expect(options).toEqual([
      { value: '', label: 'Project folder' },
      { value: '/demo/alpha', label: 'Alpha (main)' },
      { value: '/demo/beta', label: 'beta' },
    ]);
  });

  test('a current value that is none of those is added with itself as label', () => {
    expect(cwdOptions(project, '/demo/gone', 'Project folder', undefined).at(-1)).toEqual({ value: '/demo/gone', label: '/demo/gone' });
  });

  test('a current value already in the list is not added again', () => {
    expect(cwdOptions(project, '/demo/beta', 'Project folder', null)).toHaveLength(3);
  });

  test('a project with no folders has only the default', () => {
    const bare = partly<ShellProject>({ id: 'p2', name: 'Bare' });
    expect(cwdOptions(bare, undefined, 'Project folder', null)).toEqual([{ value: '', label: 'Project folder' }]);
  });
});

describe('CwdField', () => {
  test('the select shows the current value and tells the choice, null for the default', () => {
    const onChange = vi.fn();
    const view = render(<CwdField project={project} current="/demo/beta" firstOptionLabel="Project folder" extraOptions={null} onChange={onChange} />);
    const select = pickOf(view.container, 'select', HTMLSelectElement);
    expect(select.value).toBe('/demo/beta');
    expect(view.container.querySelector('.ws-cwd')?.className).toBe('ws-cwd');
    fireEvent.change(select, { target: { value: '/demo/alpha' } });
    expect(onChange).toHaveBeenLastCalledWith('/demo/alpha');
    expect(select.value).toBe('/demo/alpha');
    fireEvent.change(select, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  test('an extra class goes on the wrapper, no current value selects the default', () => {
    const view = render(<CwdField project={project} current={null} firstOptionLabel="Project folder" extraOptions={null} className="mine" onChange={() => undefined} />);
    expect(view.container.querySelector('.ws-cwd')?.className).toBe('ws-cwd mine');
    expect(pickOf(view.container, 'select', HTMLSelectElement).value).toBe('');
  });
});

describe('buildCwdField', () => {
  test('returns the .ws-cwd element, drawn, with the change callback wired', () => {
    const onChange = vi.fn();
    const field = buildCwdField({ project, current: '/demo/alpha', firstOptionLabel: 'Project folder', extraOptions: null, onChange });
    expect(field.className).toBe('ws-cwd');
    expect(field.querySelector('label')?.textContent).toBe('Sessions start in');
    const select = pickOf(field, 'select', HTMLSelectElement);
    expect(select.value).toBe('/demo/alpha');
    fireEvent.change(select, { target: { value: '/demo/beta' } });
    expect(onChange).toHaveBeenCalledWith('/demo/beta');
  });
});
