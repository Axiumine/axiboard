// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions › Who does the work: a provider, a model and an effort for
// each role, saved as they change, with what a saved value can no longer do.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as SettingsModel from '../../../../shared/src/settings-model';
import { stubView } from '../../../../testing/in-view';
import type { LocalModelState } from '../../../common/ipc/local-model-api';
import type { CodexModelAnswer } from '../../../common/ipc/types';
import type { PatchSettingAnswer } from '../../../common/ipc/settings-answers';
import { FieldState } from './field-state';
import { WhoWorksSection } from './WhoWorksSection';

type Settings = Record<string, unknown>;
type Change = { settings?: Settings | null; changed?: string[] | null };

const HARNESSES = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: true },
];
const MODELS: CodexModelAnswer[] = [
  { slug: 'gpt-a', efforts: ['low', 'high'], visible: true },
  { slug: 'gpt-b', efforts: ['low', 'medium', 'high', 'ultra'], visible: true },
];

let saved: Settings = {};
const listeners: ((change: Change) => void)[] = [];
const tell = (change: Change): void => {
  listeners.at(-1)?.(change);
};
const api = {
  getCodexModels: vi.fn<() => Promise<CodexModelAnswer[]>>(),
  patchSetting: vi.fn<(key: string, patch: Settings) => Promise<PatchSettingAnswer | null>>(),
  getLocalModel: vi.fn<() => Promise<LocalModelState | null>>(),
  onLocalModelChanged: vi.fn<(listener: (state: LocalModelState) => void) => () => void>(() => () => undefined),
  onGlobalSettingsChanged: vi.fn((listener: (change: Change) => void) => {
    listeners.push(listener);
    return () => undefined;
  }),
};
const settle = (): Promise<void> =>
  act(async () => {
    for (let turn = 0; turn < 8; turn++) await Promise.resolve();
  });

async function show(settings: Settings = {}, harnesses = HARNESSES): Promise<void> {
  saved = settings;
  render(<WhoWorksSection settings={settings} harnesses={harnesses} fields={new FieldState()} />);
  await settle();
}
const role = (name: string): HTMLElement => screen.getByRole('group', { name });
const listOf = (name: string, label: string): HTMLSelectElement => within(role(name)).getByLabelText<HTMLSelectElement>(label);
const nameOf = (name: string, label: string): HTMLInputElement => within(role(name)).getByLabelText<HTMLInputElement>(label);
const parts = (name: string): string[] => [...role(name).querySelectorAll('label > span')].map((span) => span.textContent);
const choices = (select: HTMLSelectElement): string[] => [...select.options].map((option) => option.value);
const OTHER = 'another name';
/** The names a list offers, without the default and the way to write one; none for a field. */
const suggested = (field: HTMLElement): string[] => (field instanceof HTMLSelectElement ? choices(field).filter((value) => value !== '' && value !== OTHER) : []);
const notices = (): string[] => [...document.querySelectorAll('.settings-notice')].map((notice) => notice.textContent);
const note = (): string => [...document.querySelectorAll('.settings-field-note')].map((one) => one.textContent).join('');
const pick = async (select: HTMLElement, value: string): Promise<void> => {
  fireEvent.change(select, { target: { value } });
  await settle();
};
const write = async (input: HTMLElement, value: string): Promise<void> => {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
  await settle();
};

const REASONING = 'Reasoning';
const SESSIONS = 'Sessions started for you';
const CODEX = { workSessionsProvider: 'codex', workSessionsModel: 'gpt-b', workSessionsEffort: 'ultra' };

beforeEach(() => {
  vi.clearAllMocks();
  api.getCodexModels.mockResolvedValue(MODELS);
  api.getLocalModel.mockResolvedValue(null);
  api.patchSetting.mockImplementation((_key, patch) => {
    saved = { ...saved, ...patch };
    return Promise.resolve({ ok: true, settings: saved });
  });
  Reflect.set(window, 'api', api);
  stubView();
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
  vi.unstubAllGlobals();
});

test("nothing chosen: reasoning on the local model, with an example of its name, and the sessions on their folder's settings", async () => {
  await show();
  expect(listOf(REASONING, 'Who').value).toBe('local');
  expect(parts(REASONING)).toEqual(['Who', 'Model']);
  expect(nameOf(REASONING, 'Model').placeholder).toBe('qwen3.5:4b-q4_K_M');
  expect([...listOf(SESSIONS, 'Who').selectedOptions].map((option) => option.textContent)).toEqual(['Folder settings']);
  expect(parts(SESSIONS)).toEqual(['Who']);
  expect(notices()).toEqual([]);
});

test("its words are the catalog's, so the search finds each role by its name, and by model and effort", async () => {
  await show();
  for (const key of ['workReasoningProvider', 'workSessionsProvider']) {
    const { label, help } = SettingsModel.FIELDS.find((field) => field.key === key) ?? { label: '', help: '' };
    expect([screen.getByText(label, { selector: '.settings-label' }).tagName, screen.getByText(help).className]).toEqual(['SPAN', 'settings-description']);
    expect(help).toMatch(/model and effort/);
  }
});

test('each provider offers its own models and efforts', async () => {
  await show();
  await pick(listOf(SESSIONS, 'Who'), 'claude');
  expect(suggested(nameOf(SESSIONS, 'Model'))).toEqual(['fable', 'opus', 'sonnet']);
  expect(choices(listOf(SESSIONS, 'Effort'))).toEqual(['', 'low', 'medium', 'high', 'xhigh', 'max']);
  await pick(listOf(SESSIONS, 'Who'), 'codex');
  expect(suggested(nameOf(SESSIONS, 'Model'))).toEqual(['gpt-a', 'gpt-b']);
  expect(choices(listOf(SESSIONS, 'Effort'))).toEqual(['', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
  await write(nameOf(SESSIONS, 'Model'), 'gpt-a');
  expect(choices(listOf(SESSIONS, 'Effort'))).toEqual(['', 'low', 'high']);
  expect([note(), notices()]).toEqual(['Saved', []]);
});

test('another provider takes the model and the effort away, in one save', async () => {
  await show(CODEX);
  await pick(listOf(SESSIONS, 'Who'), 'claude');
  expect(api.patchSetting.mock.calls).toEqual([['global', { workSessionsProvider: 'claude', workSessionsModel: '', workSessionsEffort: '' }]]);
  expect([nameOf(SESSIONS, 'Model').value, listOf(SESSIONS, 'Effort').value]).toEqual(['', '']);
  await pick(listOf(SESSIONS, 'Who'), '');
  expect(parts(SESSIONS)).toEqual(['Who']);
  expect(saved).toEqual({ workSessionsProvider: '', workSessionsModel: '', workSessionsEffort: '' });
});

test('a model that does not take the chosen effort puts it back to the default', async () => {
  await show(CODEX);
  await write(nameOf(SESSIONS, 'Model'), 'gpt-a');
  expect(api.patchSetting).toHaveBeenLastCalledWith('global', { workSessionsModel: 'gpt-a', workSessionsEffort: '' });
  await pick(listOf(SESSIONS, 'Effort'), 'high');
  await write(nameOf(SESSIONS, 'Model'), 'gpt-b');
  expect(api.patchSetting).toHaveBeenLastCalledWith('global', { workSessionsModel: 'gpt-b' });
});

test('with OpenCode both are written, and an effort only for a model', async () => {
  await show({ workReasoningProvider: 'opencode' });
  expect(parts(REASONING)).toEqual(['Who', 'Model']);
  await write(nameOf(REASONING, 'Model'), 'some/model');
  const effort = nameOf(REASONING, 'Effort');
  expect([effort.type, nameOf(REASONING, 'Model').placeholder]).toEqual(['text', 'provider/model']);
  await write(effort, 'thinking');
  expect(saved).toEqual({ workReasoningProvider: 'opencode', workReasoningModel: 'some/model', workReasoningEffort: 'thinking' });
});

test('a name is saved when it is left or with Enter, trimmed, and only when it changed', async () => {
  await show({ workSessionsProvider: 'claude', workSessionsModel: 'opus' });
  await pick(nameOf(SESSIONS, 'Model'), OTHER);
  fireEvent.blur(nameOf(SESSIONS, 'Model'));
  await pick(nameOf(SESSIONS, 'Model'), OTHER);
  await write(nameOf(SESSIONS, 'Model'), ' opus ');
  expect(api.patchSetting).not.toHaveBeenCalled();
  const model = nameOf(SESSIONS, 'Model');
  expect(model.value).toBe('opus');
  await pick(model, OTHER);
  const written = nameOf(SESSIONS, 'Model');
  expect([written.type, written.value, document.activeElement === written]).toEqual(['text', 'opus', true]);
  fireEvent.change(written, { target: { value: ' sonnet ' } });
  fireEvent.keyDown(written, { key: 'a' });
  expect(api.patchSetting).not.toHaveBeenCalled();
  fireEvent.keyDown(written, { key: 'Enter' });
  await settle();
  expect(api.patchSetting.mock.calls).toEqual([['global', { workSessionsModel: 'sonnet' }]]);
});

test('with a name picked, the list still has every one, the default and a way to write another', async () => {
  await show({ workSessionsProvider: 'claude' });
  await pick(nameOf(SESSIONS, 'Model'), 'opus');
  const model = listOf(SESSIONS, 'Model');
  expect([model.value, choices(model)]).toEqual(['opus', ['', 'fable', 'opus', 'sonnet', OTHER]]);
  expect([...model.options].map((option) => option.textContent)).toEqual(['Default', 'fable', 'opus', 'sonnet', 'Other…']);
});

test('a written name that is not listed stays in the list, picked', async () => {
  await show({ workSessionsProvider: 'claude' });
  await pick(nameOf(SESSIONS, 'Model'), OTHER);
  await write(nameOf(SESSIONS, 'Model'), 'claude-next');
  const model = listOf(SESSIONS, 'Model');
  expect([model.value, choices(model)]).toEqual(['claude-next', ['', 'fable', 'opus', 'sonnet', 'claude-next', OTHER]]);
});

test('a name that cannot be is not sent: the field says why and shows the saved one again', async () => {
  await show({ workSessionsProvider: 'opencode', workSessionsModel: 'a/b' });
  await write(nameOf(SESSIONS, 'Model'), 'sonnet');
  expect(api.patchSetting).not.toHaveBeenCalled();
  expect([note(), nameOf(SESSIONS, 'Model').value]).toEqual(['OpenCode names a model as provider/model.', 'a/b']);
});

test('a save that fails says why, and what was saved is there again', async () => {
  await show(CODEX);
  const failures: [() => Promise<PatchSettingAnswer | null>, string][] = [
    [() => Promise.resolve({ ok: false, settings: {}, error: 'The disk is full' }), 'The disk is full'],
    [() => Promise.reject(new Error('gone')), 'gone'],
    [() => Promise.resolve(null), 'Not saved'],
  ];
  for (const [answer, why] of failures) {
    api.patchSetting.mockImplementationOnce(answer);
    await pick(listOf(SESSIONS, 'Who'), 'claude');
    expect([note(), listOf(SESSIONS, 'Who').value, nameOf(SESSIONS, 'Model').value]).toEqual([why, 'codex', 'gpt-b']);
  }
});

test('of two quick changes, the page shows the last while the first is still being saved', async () => {
  await show();
  const answers: (() => void)[] = [];
  api.patchSetting.mockImplementation(
    (_key, patch) =>
      new Promise((resolve) => {
        answers.push(() => {
          saved = { ...saved, ...patch };
          resolve({ ok: true, settings: saved });
        });
      }),
  );
  await pick(listOf(SESSIONS, 'Who'), 'claude');
  await pick(listOf(SESSIONS, 'Who'), 'codex');
  answers[0]?.();
  await settle();
  expect(listOf(SESSIONS, 'Who').value).toBe('codex');
  answers[1]?.();
  await settle();
  expect(listOf(SESSIONS, 'Who').value).toBe('codex');
});

test('a change made elsewhere shows here, also a CLI that is turned off', async () => {
  await show();
  act(() => {
    tell({ settings: CODEX, changed: Object.keys(CODEX) });
  });
  expect([listOf(SESSIONS, 'Who').value, nameOf(SESSIONS, 'Model').value, listOf(SESSIONS, 'Effort').value]).toEqual(['codex', 'gpt-b', 'ultra']);
  act(() => {
    tell({ settings: null });
  });
  expect(listOf(SESSIONS, 'Who').value).toBe('codex');
  act(() => {
    tell({ settings: { ...CODEX, workReasoningProvider: 'codex', disabledHarnesses: ['codex'] } });
  });
  expect(notices()).toEqual(['Codex is turned off in CLI Agents, so it is not used.', 'Codex is turned off in CLI Agents, so it is not used: sessions start with the settings of their folder.']);
});

test('a CLI that is off can only be left, not chosen', async () => {
  await show(
    { workSessionsProvider: 'codex' },
    HARNESSES.map((harness) => ({ ...harness, enabled: harness.id === 'claude' })),
  );
  const disabled = [...listOf(SESSIONS, 'Who').options].map((option) => [option.value, option.disabled]);
  expect(disabled).toEqual([
    ['', false],
    ['claude', false],
    ['codex', false],
    ['opencode', true],
  ]);
});

test('a saved value that no longer holds is shown with what becomes of it', async () => {
  await show({ workReasoningProvider: 'claude', workReasoningModel: 'two words', workReasoningEffort: 'gone', workSessionsProvider: 'codex', workSessionsModel: 'gpt-old', workSessionsEffort: 'high' });
  expect(listOf(REASONING, 'Effort').value).toBe('gone');
  expect(notices()).toEqual(['“two words” cannot be the name of a model. The default one is used.', 'The effort of Claude Code is one of low, medium, high, xhigh, max. The default one is used.', 'Codex does not list the model “gpt-old” now. It is used as it is written.']);
  cleanup();
  await show({ ...CODEX, workSessionsModel: 'gpt-a' });
  expect(notices()).toEqual(['gpt-a does not list the effort “ultra” now. Choose another one if its sessions do not answer.']);
});

test('an app that does not have the call yet draws the section all the same', async () => {
  Reflect.set(window, 'api', { patchSetting: api.patchSetting });
  await show(CODEX);
  expect([nameOf(SESSIONS, 'Model').value, notices()]).toEqual(['gpt-b', []]);
});

test('without the list of Codex nothing is said to be missing', async () => {
  const answers: (() => Promise<CodexModelAnswer[]>)[] = [() => Promise.resolve([]), () => Promise.reject(new Error('no list'))];
  for (const answer of answers) {
    api.getCodexModels.mockImplementationOnce(answer);
    await show({ ...CODEX, workSessionsModel: 'gpt-old' });
    expect([notices(), suggested(nameOf(SESSIONS, 'Model'))]).toEqual([[], []]);
    cleanup();
  }
});

test('the local model is picked among those that Ollama has on this computer, or written', async () => {
  const model = (name: string, isInstalled: boolean) => ({ name, bytes: 1, isInstalled, about: '', files: [] });
  const state: LocalModelState = { isRunning: true, chosen: '', models: [model('mine', true), model('not-here', false)], download: null, problem: null };
  api.getLocalModel.mockResolvedValue(state);
  await show();
  expect(suggested(nameOf(REASONING, 'Model'))).toEqual(['mine']);
  act(() => {
    api.onLocalModelChanged.mock.calls.at(-1)?.[0]({ ...state, models: [model('mine', true), model('not-here', true)] });
  });
  expect(suggested(nameOf(REASONING, 'Model'))).toEqual(['mine', 'not-here']);
  await write(nameOf(REASONING, 'Model'), 'not-here');
  expect(api.patchSetting).toHaveBeenCalledWith('global', { workReasoningModel: 'not-here' });
  cleanup();
  api.getLocalModel.mockRejectedValue(new Error('gone'));
  await show();
  expect(suggested(nameOf(REASONING, 'Model'))).toEqual([]);
});
