// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session settings form: every kind of row, "Use folder default", the options kept behind "More options", the account
// choice and what Codex's model catalog does to the reasoning efforts. Rendered over a FormModel, as the dialogs do.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionConfigForm, mountSessionConfigForm, nextFormUid } from './SessionConfigForm';
import { FormModel } from './form-model';
import type { FormOptions } from './form-model';
import { claudeAccounts } from '../../state/claude-accounts';
import { must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { CodexModelAnswer } from '../../../common/ipc/types';

const setApi = (api: Partial<typeof window.api>): void => {
  window.api = partly<typeof window.api>(api);
};
const codexModels = (answer: () => Promise<CodexModelAnswer[]>) => vi.fn<typeof window.api.getCodexModels>(answer);

const DEFAULT = { id: 'default', label: '~/.claude', dir: '/h/.claude', signedIn: true };
const WORK = { id: 'work', label: '~/.claude-work', dir: '/h/.claude-work', signedIn: true };

beforeEach(() => {
  claudeAccounts.set([]);
  setApi({});
});

afterEach(() => {
  cleanup();
  claudeAccounts.set([]);
  Reflect.deleteProperty(window, 'api');
});

function form(options: FormOptions, host?: Element) {
  const model = new FormModel(options);
  const view = render(host ? <SessionConfigForm model={model} uid={nextFormUid()} host={host} /> : <SessionConfigForm model={model} uid={nextFormUid()} />);
  return { model, ...view };
}

const input = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);
const row = (container: HTMLElement, key: string): HTMLElement => must(container.querySelector<HTMLElement>(`[data-config-field="${key}"]`));

test('each kind of row is drawn: permission buttons, a toggle, a select, a textarea, text with suggestions', () => {
  const { container } = form({ runtime: 'claude' });
  expect([...container.querySelectorAll('.permission-option')].map((b) => b.getAttribute('data-permission'))).toContain('dangerous-skip');
  expect(input('Chrome').checked).toBe(false);
  expect(row(container, 'permissionMode').className).toContain('settings-field-wide');
  expect(row(container, 'chrome').className).toBe('settings-field');
  // The optional ones wait behind "More options".
  expect(container.querySelector('.session-config-more')?.hasAttribute('hidden')).toBe(true);
  expect(container.querySelector('.session-config-more-names')?.textContent).toContain('Model');
  fireEvent.click(screen.getByText('More options'));
  expect(container.querySelector('.session-config-more')?.hasAttribute('hidden')).toBe(false);
  expect(container.querySelector('.session-config-more-toggle')).toBeNull();
  expect([...container.querySelectorAll('datalist option')].map((o) => o.getAttribute('value'))).toEqual(['fable', 'opus', 'sonnet']);
  expect(input('Model').getAttribute('list')).toContain('-model');
  expect(container.querySelector('textarea.settings-input')).not.toBeNull();
  expect(container.querySelector('select.settings-select')).not.toBeNull();
  expect(input('Custom Arguments').getAttribute('list')).toBeNull();
  expect(container.querySelector('.settings-description')?.textContent).not.toBe('');
});

test('typing, picking and ticking go to the model; the textarea and the select too', () => {
  const onChange = vi.fn();
  const { model, container } = form({ runtime: 'claude', onChange });
  fireEvent.click(screen.getByText('More options'));
  fireEvent.input(input('Chrome'), { target: { checked: true } });
  expect(model.saved.chrome).toBe(true);
  fireEvent.input(input('Model'), { target: { value: 'opus' } });
  expect(model.saved.model).toBe('opus');
  fireEvent.input(must(container.querySelector<HTMLTextAreaElement>('textarea')), { target: { value: 'be brief' } });
  expect(model.saved.appendSystemPrompt).toBe('be brief');
  const effort = screen.getByLabelText<HTMLSelectElement>('Effort');
  fireEvent.input(effort, { target: { value: effort.options.item(1)?.value } });
  expect(model.saved.effort).toBe(effort.options.item(1)?.value);
  expect(onChange).toHaveBeenCalledTimes(4);
});

test('the permission buttons pick a mode, the dangerous skip, and Default again', () => {
  const { model, container } = form({ runtime: 'claude' });
  const pick = (name: string) => fireEvent.click(must(container.querySelector<HTMLElement>(`[data-permission="${name}"]`)));
  pick('plan');
  expect(model.saved).toMatchObject({ permissionMode: 'plan', dangerouslySkipPermissions: false });
  expect(container.querySelector('[data-permission="plan"]')?.classList.contains('selected')).toBe(true);
  pick('dangerous-skip');
  expect(model.saved.dangerouslySkipPermissions).toBe(true);
  expect(container.querySelector('.permission-option.dangerous')?.classList.contains('selected')).toBe(true);
  expect(container.querySelector('[data-permission="plan"]')?.classList.contains('selected')).toBe(false);
  pick('');
  expect(model.saved.permissionMode).toBeNull();
  fireEvent.click(must(container.querySelector<HTMLElement>('.perm-name')));
});

test('with folder defaults a row says so, and one the user set can go back to the folder default', () => {
  const { model, container } = form({ runtime: 'claude', inherit: true, defaults: { chrome: true, model: 'sonnet', permissionMode: 'plan' }, overrides: { chrome: false, model: 'opus', permissionMode: 'acceptEdits' } });
  fireEvent.click(screen.getByText('More options'));
  expect(row(container, 'chrome').querySelector('.session-config-reset')).not.toBeNull();
  expect(row(container, 'customArgs').querySelector('.session-config-inheritance')?.textContent).toBe('Folder default');

  fireEvent.click(must(row(container, 'chrome').querySelector<HTMLElement>('.session-config-reset')));
  expect(input('Chrome').checked).toBe(true);
  expect(model.saved.chrome).toBeUndefined();

  fireEvent.click(must(row(container, 'model').querySelector<HTMLElement>('.session-config-reset')));
  expect(input('Model').value).toBe('sonnet');
  expect(model.saved.model).toBeUndefined();

  fireEvent.click(must(row(container, 'permissionMode').querySelector<HTMLElement>('.session-config-reset')));
  expect(model.values.permissionMode).toBe('plan');
  expect(row(container, 'chrome').querySelector('.session-config-reset')).toBeNull();
});

test('a click on a row that is neither a reset nor a permission button does nothing', () => {
  const { model, container } = form({ runtime: 'claude', inherit: true });
  fireEvent.click(must(row(container, 'chrome').querySelector<HTMLElement>('.settings-label')));
  expect(model.saved).toEqual({});
});

test('the account of a session: not offered with one account, a choice with several, and a remembered one stays', () => {
  const { container } = form({ runtime: 'claude' });
  expect(container.querySelector('[data-config-field="claudeConfigDir"]')).toBeNull();
  cleanup();

  claudeAccounts.set([DEFAULT, WORK]);
  const several = form({ runtime: 'claude', overrides: { claudeConfigDir: 'old' } });
  const select = screen.getByLabelText<HTMLSelectElement>('Claude account');
  expect([...select.options].map((o) => o.value)).toEqual(['', 'default', 'work', 'old']);
  expect(select.value).toBe('old');
  fireEvent.input(select, { target: { value: 'work' } });
  expect(several.model.saved.claudeConfigDir).toBe('work');
  cleanup();

  claudeAccounts.set([DEFAULT]);
  form({ runtime: 'claude', overrides: { claudeConfigDir: 'default' } });
  expect([...screen.getByLabelText<HTMLSelectElement>('Claude account').options].map((o) => o.value)).toEqual(['', 'default']);
});

test('a resume form leaves out what only a new session reads', () => {
  const { container } = form({ runtime: 'claude', resume: true });
  expect(container.querySelector('[data-config-field="worktree"]')).toBeNull();
});

test('the form is mounted into a container at once and gives back what the user chose', () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const handle = mountSessionConfigForm(host, { runtime: 'claude', overrides: { chrome: true } });
  expect(host.querySelector('[data-config-field="chrome"]')).not.toBeNull();
  expect(handle.getOverrides()).toEqual({ chrome: true });
  expect(handle.getOptions().chrome).toBe(true);
  host.remove();
});

const MODELS = [
  { slug: 'gpt-a', label: 'GPT A', visible: true, efforts: ['low', 'medium'] },
  { slug: 'gpt-b', label: 'GPT B', visible: false, efforts: [] },
  { slug: 'gpt-c', label: 'GPT C', visible: true },
];

async function codexForm(extra: Partial<FormOptions> = {}, host?: Element) {
  setApi({ getCodexModels: codexModels(() => Promise.resolve(MODELS)) });
  const result = form({ runtime: 'codex', ...extra }, host);
  fireEvent.click(screen.getByText('More options'));
  await waitFor(() => expect(result.container.querySelectorAll('datalist option')).toHaveLength(2));
  return result;
}

test("Codex's model catalog offers its visible models", async () => {
  const { container } = await codexForm();
  expect([...container.querySelectorAll('datalist option')].map((o) => o.getAttribute('value'))).toEqual(['gpt-a', 'gpt-c']);
  expect(window.api.getCodexModels).toHaveBeenCalledTimes(1);
});

test('a model that does not support an effort disables it, and the effort the user had goes back to Default with a note', async () => {
  const { container, model } = await codexForm({ overrides: { codexEffort: 'high' } });
  const effort = screen.getByLabelText<HTMLSelectElement>('Reasoning Effort');
  expect(effort.value).toBe('high');
  fireEvent.input(input('Model'), { target: { value: 'gpt-a' } });
  await waitFor(() => expect(effort.value).toBe(''));
  expect(model.saved.codexEffort).toBe('');
  const note = must(container.querySelector<HTMLElement>('.session-config-note'));
  expect(note.hidden).toBe(false);
  expect(note.textContent).toBe('gpt-a does not support High, so this is back to Default');
  expect([...effort.options].filter((o) => o.disabled).map((o) => o.value)).toContain('high');
  expect(effort.querySelector('option[value=""]')?.hasAttribute('disabled')).toBe(false);
  expect(effort.querySelector('option[value="low"]')?.hasAttribute('disabled')).toBe(false);
});

test('a model that supports the effort keeps it, and one the catalog does not list or lists without efforts limits nothing', async () => {
  const { container } = await codexForm({ overrides: { codexEffort: 'low' } });
  fireEvent.input(input('Model'), { target: { value: 'gpt-a' } });
  const effort = screen.getByLabelText<HTMLSelectElement>('Reasoning Effort');
  expect(effort.value).toBe('low');
  expect(must(container.querySelector<HTMLElement>('.session-config-note')).hidden).toBe(true);
  fireEvent.input(input('Model'), { target: { value: 'unknown-model' } });
  fireEvent.input(input('Model'), { target: { value: 'gpt-b' } });
  fireEvent.input(input('Model'), { target: { value: 'gpt-c' } });
  expect([...effort.options].some((o) => o.disabled)).toBe(false);
  expect(effort.value).toBe('low');
  fireEvent.input(effort, { target: { value: 'medium' } });
});

test('going back to the folder default of the model limits the efforts again', async () => {
  const { container, model } = await codexForm({ inherit: true, defaults: { codexModel: 'gpt-a' }, overrides: { codexModel: 'gpt-c', codexEffort: 'high' } });
  const effort = screen.getByLabelText<HTMLSelectElement>('Reasoning Effort');
  fireEvent.click(must(container.querySelector<HTMLElement>('[data-config-field="codexModel"] .session-config-reset')));
  await waitFor(() => expect(effort.value).toBe(''));
  expect(model.saved.codexEffort).toBe('');
  expect(model.values.codexModel).toBe('gpt-a');
});

test('the catalog is asked for once, and only when there is a model and an effort row and an api for it', async () => {
  setApi({});
  form({ runtime: 'codex' });
  cleanup();
  const getCodexModels = codexModels(() => Promise.resolve(MODELS));
  setApi({ getCodexModels });
  form({ runtime: 'claude' });
  expect(getCodexModels).not.toHaveBeenCalled();
  cleanup();
  Reflect.deleteProperty(window, 'api');
  form({ runtime: 'codex' });
  cleanup();
  setApi({ getCodexModels });
  const { rerender, model } = form({ runtime: 'codex' });
  rerender(<SessionConfigForm model={model} uid={99} />);
  await waitFor(() => expect(getCodexModels).toHaveBeenCalledTimes(1));
});

test('a catalog that comes after the form went, or with no models, or fails, changes nothing', async () => {
  let resolve: (value: CodexModelAnswer[]) => void = () => {};
  setApi({
    getCodexModels: codexModels(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    ),
  });
  const first = form({ runtime: 'codex' });
  first.unmount();
  resolve(MODELS);
  await Promise.resolve();

  for (const answer of [[], 'nope', null]) {
    // Answers that are no list of models.
    setApi({ getCodexModels: codexModels(() => Promise.resolve(unchecked<CodexModelAnswer[]>(answer))) });
    const { container, unmount } = form({ runtime: 'codex' });
    await waitFor(() => expect(window.api.getCodexModels).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelectorAll('datalist option')).toHaveLength(0);
    unmount();
  }
  setApi({ getCodexModels: codexModels(() => Promise.reject(new Error('offline'))) });
  const failing = form({ runtime: 'codex' });
  await waitFor(() => expect(window.api.getCodexModels).toHaveBeenCalled());
  expect(failing.container.querySelectorAll('datalist option')).toHaveLength(0);
});

test('a catalog for a form whose host left the page is dropped', async () => {
  const host = document.createElement('div');
  setApi({ getCodexModels: codexModels(() => Promise.resolve(MODELS)) });
  const { container } = form({ runtime: 'codex' }, host);
  await waitFor(() => expect(window.api.getCodexModels).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  expect(container.querySelectorAll('datalist option')).toHaveLength(0);
});

test('a value the model does not have shows as an empty field', () => {
  const model = new FormModel({ runtime: 'claude' });
  delete model.initial.chrome;
  delete model.initial.model;
  render(<SessionConfigForm model={model} uid={nextFormUid()} />);
  expect(input('Chrome').checked).toBe(false);
  expect(input('Model').value).toBe('');
});

test('a row without choices draws no buttons or options, and a form with every optional row set has no "More options"', () => {
  const model = new FormModel({ runtime: 'claude' });
  const permission = model.fields.find((f) => f.type === 'permission');
  const effort = model.fields.find((f) => f.key === 'effort');
  if (!permission || !effort) throw new Error('rows missing');
  (model as { visible: unknown }).visible = [
    { ...permission, choices: undefined },
    { ...effort, choices: undefined, more: false },
  ];
  (model as { tucked: unknown }).tucked = [];
  const { container } = render(<SessionConfigForm model={model} uid={nextFormUid()} />);
  expect(container.querySelectorAll('.permission-option')).toHaveLength(1);
  expect(container.querySelectorAll('select.settings-select option')).toHaveLength(0);
  expect(container.querySelector('.session-config-more-toggle')).toBeNull();
  expect(container.querySelector('.session-config-more')).toBeNull();
});

test('an OpenCode form whose optional rows all have values has nothing behind "More options"', () => {
  const { container } = form({ runtime: 'opencode', overrides: { opencodeModel: 'a/b', opencodeEffort: 'high', preLaunchCmd: 'x' } });
  expect(container.querySelector('.session-config-more')).toBeNull();
  expect(input('Model').value).toBe('a/b');
});

test('an effort the row has no option for is described by its own value', async () => {
  setApi({ getCodexModels: codexModels(() => Promise.resolve(MODELS)) });
  const model = new FormModel({ runtime: 'codex', overrides: { codexEffort: 'high' } });
  const strip = (f: { modelField?: string }) => (f.modelField ? { ...f, choices: [] } : f);
  (model as { visible: unknown }).visible = model.visible.map(strip);
  (model as { tucked: unknown }).tucked = model.tucked.map(strip);
  const { container } = render(<SessionConfigForm model={model} uid={nextFormUid()} />);
  fireEvent.click(screen.getByText('More options'));
  await waitFor(() => expect(container.querySelectorAll('datalist option')).toHaveLength(2));
  fireEvent.input(input('Model'), { target: { value: 'gpt-a' } });
  await waitFor(() => expect(container.querySelector('.session-config-note')?.textContent).toBe('gpt-a does not support high, so this is back to Default'));
});

test('an effort row that is not on the page when the catalog comes is passed over', async () => {
  setApi({ getCodexModels: codexModels(() => Promise.resolve(MODELS)) });
  const model = new FormModel({ runtime: 'codex' });
  (model as { visible: unknown }).visible = model.visible.filter((f) => !f.modelField);
  (model as { tucked: unknown }).tucked = model.tucked.filter((f) => !f.modelField);
  const { container } = render(<SessionConfigForm model={model} uid={nextFormUid()} />);
  fireEvent.click(screen.getByText('More options'));
  await waitFor(() => expect(container.querySelectorAll('datalist option')).toHaveLength(2));
  expect(container.querySelector('.session-config-note')).toBeNull();
});
