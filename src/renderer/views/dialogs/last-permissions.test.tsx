// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last permissions chosen (last-permissions.ts): what of a form becomes them, how they are saved, what the form says
// of them, and the words of the mode a CLI starts with.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../app/report-error', () => ({ reportError: vi.fn() }));

import { reportError } from '../../app/report-error';
import { FormModel, type Values } from '../session-config-form/form-model';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { chosenPermissions, modesOf, permissionsLine, saveLastPermissions, startWords } from './last-permissions';

const api = { patchSetting: vi.fn(), getEffectiveSettings: vi.fn(), getSetting: vi.fn() };
beforeEach(() => {
  api.patchSetting.mockResolvedValue({ ok: true, settings: {} });
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  vi.clearAllMocks();
  Reflect.deleteProperty(window, 'api');
});

const form = (runtime: string, defaults: Values, overrides: Values = {}): FormModel => new FormModel({ runtime, defaults, overrides });
const pick = (model: FormModel, key: string, value: string | boolean): void =>
  model.input(
    must(
      model.fields.find((field) => field.key === key),
      key,
    ),
    value,
  );

describe('what of the form is the last choice', () => {
  test('nothing, when no permission was changed, whatever else was', () => {
    for (const runtime of ['claude', 'codex', 'opencode']) expect(chosenPermissions(form(runtime, {}), {})).toBeNull();
    const claude = form('claude', { permissionMode: 'plan' });
    pick(claude, 'model', 'opus');
    expect(chosenPermissions(claude, {})).toBeNull();
  });

  test('nothing, when the form is back on what it opened with', () => {
    const model = form('claude', { permissionMode: 'auto' });
    model.pickPermission('plan');
    model.pickPermission('auto');
    expect(chosenPermissions(model, {})).toBeNull();
    model.pickPermission('dangerous-skip');
    model.pickPermission('dangerous-skip');
    expect(chosenPermissions(model, {})).toBeNull();
  });

  test('nothing, of what a split opens the form with: the user did not change it', () => {
    expect(chosenPermissions(form('claude', { permissionMode: 'auto' }, { permissionMode: 'plan' }), {})).toBeNull();
  });

  test.each([
    ['plan', 'plan'],
    ['', null],
    ['dangerous-skip', 'bypassPermissions'],
  ])('of Claude, the mode; Dangerous Skip is Bypass: %s', (pressed, permissionMode) => {
    const model = form('claude', { permissionMode: 'auto' });
    model.pickPermission(pressed);
    expect(chosenPermissions(model, {})).toEqual({ permissionMode });
  });

  test('of Claude, the mode shown when a skip the form opened with is put away', () => {
    const model = form('claude', {}, { dangerouslySkipPermissions: true });
    model.pickPermission('auto');
    expect(chosenPermissions(model, {})).toEqual({ permissionMode: 'auto' });
  });

  test('of Codex, only what was changed: what the folder says of the other is no choice', () => {
    const model = form('codex', { codexSandbox: 'workspace-write', codexApproval: 'never' });
    pick(model, 'codexSandbox', 'read-only');
    expect(chosenPermissions(model, {})).toEqual({ codexSandbox: 'read-only' });
    pick(model, 'codexApproval', '');
    expect(chosenPermissions(model, {})).toEqual({ codexSandbox: 'read-only', codexApproval: '' });
  });

  test('of Codex, Bypass Approvals and Sandbox is Full Access and Never; taken off, both as the form shows them', () => {
    const on = form('codex', { codexSandbox: 'read-only' });
    pick(on, 'dangerouslySkipPermissions', true);
    expect(chosenPermissions(on, {})).toEqual({ codexSandbox: 'danger-full-access', codexApproval: 'never' });
    const off = form('codex', { codexSandbox: 'workspace-write', codexApproval: 'on-request' }, { dangerouslySkipPermissions: true });
    pick(off, 'dangerouslySkipPermissions', false);
    expect(chosenPermissions(off, {})).toEqual({ codexSandbox: 'workspace-write', codexApproval: 'on-request' });
  });

  test('with Bypass Approvals and Sandbox taken off, not what the folder has of its own, unless it was changed', () => {
    const folder = { codexSandbox: 'danger-full-access', codexApproval: 'never' };
    const off = (): FormModel => {
      const model = form('codex', folder, { dangerouslySkipPermissions: true });
      pick(model, 'dangerouslySkipPermissions', false);
      return model;
    };
    expect(chosenPermissions(off(), folder)).toBeNull();
    expect(chosenPermissions(off(), { codexSandbox: 'danger-full-access' })).toEqual({ codexApproval: 'never' });
    const changed = off();
    pick(changed, 'codexSandbox', 'read-only');
    expect(chosenPermissions(changed, folder)).toEqual({ codexSandbox: 'read-only' });
  });

  test('of Claude too: a Dangerous Skip taken off in a folder with a mode of its own is no choice for the others', () => {
    const model = form('claude', { permissionMode: null }, { dangerouslySkipPermissions: true, permissionMode: null });
    model.pickPermission('dangerous-skip');
    expect(chosenPermissions(model, { permissionMode: null })).toBeNull();
    model.pickPermission('plan');
    expect(chosenPermissions(model, { permissionMode: null })).toEqual({ permissionMode: 'plan' });
  });

  test('of OpenCode, nothing: it has no setting for it', () => {
    const model = form('opencode', {});
    pick(model, 'dangerouslySkipPermissions', true);
    expect(chosenPermissions(model, {})).toBeNull();
  });
});

describe('saving it', () => {
  test('goes in the global settings; with nothing chosen, nothing is asked', async () => {
    await saveLastPermissions({ permissionMode: 'plan' });
    expect(api.patchSetting).toHaveBeenCalledExactlyOnceWith('global', { permissionMode: 'plan' });
    await saveLastPermissions(null);
    expect(api.patchSetting).toHaveBeenCalledOnce();
    expect(reportError).not.toHaveBeenCalled();
  });

  test.each([
    ['refused', () => Promise.resolve({ ok: false, error: 'Invalid Permission Mode' }), 'Invalid Permission Mode'],
    ['not answered', () => Promise.resolve(null), 'no answer'],
    ['failed', () => Promise.reject(new Error('the database is locked')), 'the database is locked'],
  ])('never throws, and says in the log that it was %s', async (_name, answer, said) => {
    api.patchSetting.mockImplementation(answer);
    await expect(saveLastPermissions({ permissionMode: 'plan' })).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledExactlyOnceWith('step', expect.objectContaining({ message: said }), 'save the last permissions');
  });
});

describe('the line of the form', () => {
  test('says where the choice goes', () => {
    expect(permissionsLine('claude', {})).toBe('If you change it, your next sessions start with it too, and so do scheduled tasks and night work.');
    expect(permissionsLine('codex', {})).toBe('If you change these, your next sessions start with them too, and so do scheduled tasks and night work.');
  });

  test('in a folder with a mode of its own, says that the folder keeps it', () => {
    const line = 'This folder has a mode of its own. If you change it here, it holds for this session and for new sessions in other folders.';
    expect(permissionsLine('claude', { permissionMode: 'plan' })).toBe(line);
    expect(permissionsLine('claude', { permissionMode: null })).toBe(line);
    expect(permissionsLine('claude', { codexSandbox: 'read-only', model: 'opus' })).not.toBe(line);
  });

  test('of Codex, says which of the two the folder keeps', () => {
    expect(permissionsLine('codex', { codexSandbox: 'read-only', codexApproval: 'never' })).toBe('This folder has permissions of its own. If you change them here, they hold for this session and for new sessions in other folders.');
    expect(permissionsLine('codex', { codexSandbox: 'read-only' })).toBe('This folder has a sandbox of its own. If you change it here, it holds for this session and for new sessions in other folders. The approval holds for your next sessions here too.');
    expect(permissionsLine('codex', { codexApproval: 'never' })).toBe('This folder has an approval of its own. If you change it here, it holds for this session and for new sessions in other folders. The sandbox holds for your next sessions here too.');
  });

  test('is not there for a CLI with no such setting', () => {
    expect(permissionsLine('opencode', {})).toBeUndefined();
  });
});

describe('the words of a start', () => {
  test.each([
    ['claude', { permissionMode: 'bypassPermissions' }, {}, 'Bypass'],
    ['claude', { permissionMode: 'plan' }, { permissionMode: 'plan' }, 'Plan Mode · this folder'],
    ['claude', { permissionMode: 'plan' }, { codexSandbox: 'read-only' }, 'Plan Mode'],
    ['claude', { permissionMode: null }, { permissionMode: null }, ''],
    ['claude', {}, {}, ''],
    ['codex', { codexSandbox: 'danger-full-access', codexApproval: 'never' }, { codexSandbox: 'danger-full-access' }, 'Full Access, Never · this folder'],
    ['codex', { codexSandbox: 'workspace-write', codexApproval: '' }, {}, 'Workspace Write'],
    ['codex', { codexSandbox: '', codexApproval: 'never' }, {}, 'Default, Never'],
    ['codex', { codexSandbox: '', codexApproval: '' }, {}, ''],
    ['opencode', { permissionMode: 'bypassPermissions' }, {}, ''],
  ])('%s with %j, of the folder %j: “%s”', (cli, effective, own, words) => {
    expect(startWords(cli, { effective, own })).toBe(words);
  });

  test('are read once for all the rows of a menu, when the first is drawn', async () => {
    api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'plan', codexSandbox: 'read-only' });
    api.getSetting.mockResolvedValue({ permissionMode: 'plan' });
    const words = modesOf('/work/demo');
    expect(api.getEffectiveSettings).not.toHaveBeenCalled();
    expect(await Promise.all([words('claude'), words('codex')])).toEqual(['Plan Mode · this folder', 'Read Only']);
    expect(api.getEffectiveSettings).toHaveBeenCalledExactlyOnceWith('/work/demo');
    expect(api.getSetting).toHaveBeenCalledExactlyOnceWith('project:/work/demo');
  });

  test('are none when the settings cannot be read', async () => {
    api.getEffectiveSettings.mockRejectedValue(new Error('gone'));
    api.getSetting.mockResolvedValue(null);
    expect(await modesOf('/work/demo')('claude')).toBe('');
  });
});
