// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of a session settings form: what is saved, what shows, and the edits the form makes.
import { expect, test, vi } from 'vitest';
import { FormModel } from './form-model';
import type { Field } from '../../../../shared/src/session-config';

const field = (model: FormModel, key: string): Field => {
  const found = model.fields.find((f) => f.key === key);
  if (!found) throw new Error(`no field ${key}`);
  return found;
};

test('a new form shows the defaults, tucks the optional settings away and saves nothing', () => {
  const model = new FormModel({ runtime: 'claude' });
  expect(model.saved).toEqual({});
  expect(model.values.model).toBe('');
  expect(model.initial).toEqual(model.values);
  expect(model.inherit).toBe(false);
  expect(model.fields.map((f) => f.key)).not.toContain('dangerouslySkipPermissions');
  expect(model.tucked.map((f) => f.key)).toContain('model');
  expect(model.visible.map((f) => f.key)).toContain('permissionMode');
  expect(model.getOverrides()).toEqual({});
});

test('a setting that has a value stays in view, and a resume form hides what only a new session reads', () => {
  const model = new FormModel({ runtime: 'claude', overrides: { model: 'opus' }, resume: true, inherit: true });
  expect(model.inherit).toBe(true);
  expect(model.visible.map((f) => f.key)).toContain('model');
  expect(model.fields.map((f) => f.key)).not.toContain('worktree');
  expect(new FormModel({ runtime: 'claude' }).fields.map((f) => f.key)).toContain('worktree');
});

test('the settings the caller does not offer are left out, tucked or not', () => {
  const model = new FormModel({ runtime: 'claude', without: ['worktree', 'worktreeName'] });
  const keys = [...model.visible, ...model.tucked].map((f) => f.key);
  expect(keys).not.toContain('worktree');
  expect(keys).not.toContain('worktreeName');
  expect(keys).toContain('model');
});

test('overrides the runtime does not know are refused', () => {
  expect(() => new FormModel({ runtime: 'claude', overrides: { nonsense: 1 } })).toThrow('Unsupported claude setting: nonsense');
});

test('typing saves the value, shows it, tells the listeners and gives onChange a copy', () => {
  const onChange = vi.fn<(values: Record<string, unknown>) => void>();
  const model = new FormModel({ runtime: 'claude', onChange, defaults: { model: 'sonnet' } });
  expect(model.values.model).toBe('sonnet');
  const listener = vi.fn();
  const unsubscribe = model.subscribe(listener);
  const before = model.getVersion();

  model.input(field(model, 'model'), 'opus');
  expect(model.saved.model).toBe('opus');
  expect(model.values.model).toBe('opus');
  expect(model.getVersion()).toBe(before + 1);
  expect(listener).toHaveBeenCalledTimes(1);
  const copy = onChange.mock.calls[0]?.[0];
  expect(copy).toEqual({ model: 'opus' });
  expect(copy).not.toBe(model.saved);
  expect(model.getOptions().model).toBe('opus');
  expect(model.getOverrides()).toEqual({ model: 'opus' });

  unsubscribe();
  model.input(field(model, 'model'), 'fable');
  expect(listener).toHaveBeenCalledTimes(1);
});

test('a row is custom once the user set one of its keys; a permission row owns the skip flag too', () => {
  const model = new FormModel({ runtime: 'claude' });
  const mode = field(model, 'permissionMode');
  expect(model.keys(mode)).toEqual(['permissionMode', 'dangerouslySkipPermissions']);
  expect(model.keys(field(model, 'model'))).toEqual(['model']);
  expect(model.isCustom(mode)).toBe(false);
  expect(model.isCustom(field(model, 'model'))).toBe(false);
  model.input(field(model, 'model'), 'opus');
  expect(model.isCustom(field(model, 'model'))).toBe(true);
  expect(model.isCustom(mode)).toBe(false);
});

test('picking a permission mode, the dangerous skip, then Default', () => {
  const onChange = vi.fn();
  const model = new FormModel({ runtime: 'claude', onChange });
  model.pickPermission('plan');
  expect(model.saved).toEqual({ dangerouslySkipPermissions: false, permissionMode: 'plan' });
  expect(model.values.permissionMode).toBe('plan');
  expect(model.isCustom(field(model, 'permissionMode'))).toBe(true);

  model.pickPermission('dangerous-skip');
  expect(model.saved).toEqual({ dangerouslySkipPermissions: true, permissionMode: null });
  expect(model.values.dangerouslySkipPermissions).toBe(true);

  // Pressing the dangerous one again turns it off.
  model.pickPermission('dangerous-skip');
  expect(model.saved.dangerouslySkipPermissions).toBe(false);

  model.pickPermission('');
  expect(model.saved.permissionMode).toBeNull();
  expect(onChange).toHaveBeenCalledTimes(4);
});

test('the dangerous skip pressed twice puts back what the row had before it', () => {
  const twice = (model: FormModel): FormModel => {
    model.pickPermission('dangerous-skip');
    model.pickPermission('dangerous-skip');
    return model;
  };
  const model = twice(new FormModel({ runtime: 'claude', defaults: { permissionMode: 'default' }, overrides: { chrome: true } }));
  expect(model.values).toEqual(model.initial);
  expect(model.saved, 'the row follows its folder again').toEqual({ chrome: true });

  model.pickPermission('plan');
  expect(twice(model).values).toMatchObject({ permissionMode: 'plan', dangerouslySkipPermissions: false });

  const resumed = new FormModel({ runtime: 'claude', overrides: { permissionMode: 'acceptEdits' }, resume: true });
  expect(twice(resumed).getOverrides()).toEqual({ permissionMode: 'acceptEdits' });
});

test('a dangerous skip the form opened with has no mode before it: taken off, the mode is the one of the CLI', () => {
  const model = new FormModel({ runtime: 'claude', defaults: { permissionMode: 'bypassPermissions' }, overrides: { dangerouslySkipPermissions: true } });
  model.pickPermission('dangerous-skip');
  expect(model.values).toMatchObject({ permissionMode: null, dangerouslySkipPermissions: false });
});

test('forgetting a row drops its own values and shows the default again, without telling the listeners', () => {
  const onChange = vi.fn();
  const model = new FormModel({ runtime: 'claude', onChange, defaults: { model: 'sonnet' } });
  model.input(field(model, 'model'), 'opus');
  onChange.mockClear();
  model.forget(field(model, 'model'));
  expect(model.saved).toEqual({});
  expect(model.values.model).toBe('sonnet');
  expect(onChange).not.toHaveBeenCalled();

  model.pickPermission('dangerous-skip');
  model.forget(field(model, 'permissionMode'));
  expect(model.saved).toEqual({});
});
