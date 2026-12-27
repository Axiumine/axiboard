// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { cliChoices } from '@axiboard/shared/cli-choices';
import { FIELDS } from '@axiboard/shared/settings-model';
import type { SettingsField } from '../model';
import type { GlobalSettingsInfo } from '../types';
import { effortLeftBehind, workNames } from '../work';

jest.mock('@/store/connection', () => ({ useConnection: () => null, useCapability: () => false }));

const field = (key: string) => FIELDS.find((one) => one.key === key) as SettingsField;
const saved = (values: Record<string, string>) => ({ values: { workReasoningProvider: 'local', ...values } }) as unknown as GlobalSettingsInfo;
const clis = cliChoices(
  ['claude', 'codex', 'opencode'].map((id) => ({ id, enabled: true })),
  [
    { slug: 'gpt-a', efforts: ['low', 'high'], visible: true },
    { slug: 'gpt-b', efforts: ['low'], visible: true },
  ],
);
const names = (key: string, values: Record<string, string>) => workNames(field(key), saved(values), clis).map((one) => one.key);

describe('the names to pick from', () => {
  it('are the models of the provider of their role, and the efforts of its model, after the default one', () => {
    expect(names('workReasoningModel', { workReasoningProvider: 'claude' })).toEqual(['', 'fable', 'opus', 'sonnet']);
    expect(names('workSessionsModel', { workSessionsProvider: 'codex' })).toEqual(['', 'gpt-a', 'gpt-b']);
    expect(names('workSessionsEffort', { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a' })).toEqual(['', 'low', 'high']);
    expect(workNames(field('workReasoningEffort'), saved({ workReasoningProvider: 'claude' }), clis)[0]).toEqual({ key: '', label: 'Default' });
  });

  it('are none where only the CLI knows them, for nobody, and for another setting', () => {
    for (const provider of ['local', 'opencode']) expect(names('workReasoningModel', { workReasoningProvider: provider })).toEqual([]);
    expect(names('workReasoningEffort', { workReasoningProvider: 'opencode', workReasoningModel: 'a/b' })).toEqual([]);
    expect(names('workSessionsModel', { workSessionsProvider: '' })).toEqual([]);
    expect(names('workReasoningProvider', {})).toEqual([]);
    expect(names('codexModel', {})).toEqual([]);
  });
});

it('an effort the new model does not take is left behind, and any other stays', () => {
  const values = { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high' };
  const left = (key: string, name: string, changed = {}) => effortLeftBehind(field(key), name, saved({ ...values, ...changed }), clis);
  expect(left('workSessionsModel', 'gpt-b')).toBe('workSessionsEffort');
  expect(left('workSessionsModel', ' gpt-a ')).toBeNull();
  expect(left('workSessionsModel', 'gpt-of-tomorrow')).toBeNull();
  expect(left('workSessionsModel', 'gpt-b', { workSessionsEffort: '' })).toBeNull();
  expect(left('workSessionsModel', 'a/b', { workSessionsProvider: 'opencode' })).toBeNull();
  expect(left('workSessionsEffort', 'low')).toBeNull();
  expect(left('codexModel', 'gpt-b')).toBeNull();
});
