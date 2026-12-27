// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FactorySettings, ProviderStatus } from '../../../common/factory/types';
import { STAGE_HELP } from '../../../../shared/src/factory-labels';
import { installApi, restoreApi, settingsOf } from './panels.scenarios';
import { consentedSettings, modelOf, statusOf } from './provider.scenarios';
import { SettingsPanel } from './SettingsPanel';

afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function setup(settings: FactorySettings = consentedSettings(), providers: ProviderStatus | 'unknown' = statusOf()) {
  const api = installApi({
    saveFactorySettings: vi.fn((_id: string, patch: Partial<FactorySettings>) => Promise.resolve({ ok: true, settings: { ...settings, ...patch } })),
    factoryAction: vi.fn().mockResolvedValue({ ok: true }),
    factoryModels: vi.fn().mockResolvedValue({ models: [modelOf({ id: 'beta/chat:free', name: 'Beta Chat', free: true })], readAt: '2026-12-18T10:00:00.000Z', stale: false }),
  });
  render(<SettingsPanel projectId="p1" projectName="Demo" settings={settings} folders={['/work/app']} providers={providers === 'unknown' ? undefined : providers} />);
  return api;
}

const provider = (stage: string): HTMLSelectElement => screen.getByLabelText<HTMLSelectElement>(`Provider for ${stage}`);
const save = (): void => {
  fireEvent.click(screen.getByText('Save'));
};

describe('the rows', () => {
  test('there is one for each stage, review included, each with its provider on Claude Code', () => {
    setup();
    for (const stage of ['intake', 'spec', 'build', 'review', 'approve'] satisfies (keyof typeof STAGE_HELP)[]) {
      expect(provider(stage).value).toBe('claude');
      expect(document.getElementById(`fx-help-${stage}`)?.textContent).toBe(STAGE_HELP[stage]);
    }
    expect(
      within(provider('spec'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Claude Code', 'Codex', 'OpenCode']);
  });

  test('OpenCode is not in the list of any stage while the project does not offer it', () => {
    setup(consentedSettings({ opencodeOffered: false }));
    for (const stage of ['intake', 'spec', 'build', 'review', 'approve']) {
      expect(
        within(provider(stage))
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Claude Code', 'Codex']);
    }
  });

  test('review has no Claude model of its own: each reviewer keeps its model', () => {
    setup();
    expect(screen.queryByLabelText('Model for review')).toBeNull();
    expect(screen.getByText('Each reviewer keeps its Claude model')).toBeInTheDocument();
    expect(screen.getByLabelText('Model for build')).toBeInTheDocument();
  });

  test('a provider that is not offered is disabled, with the reason as its title', () => {
    setup(settingsOf({ opencodeOffered: true }), statusOf({ codex: { available: true, version: '0.1.0', auth: null, supported: false, why: 'Needs a newer Codex' } }));
    const options = within(provider('spec')).getAllByRole<HTMLOptionElement>('option');
    expect(options.map((option) => option.disabled)).toEqual([false, true, true]);
    expect(options[1]?.title).toBe('Needs a newer Codex');
    expect(options[2]?.title).toMatch(/Allow OpenCode for this project first/);
  });

  test('the build offers OpenCode, and says what to know once it is chosen', () => {
    setup();
    const options = within(provider('build')).getAllByRole<HTMLOptionElement>('option');
    expect(options.map((option) => option.disabled)).toEqual([false, false, false]);
    expect(screen.queryByText(/A free model does not reach the end of a job/)).toBeNull();
    fireEvent.change(provider('build'), { target: { value: 'opencode' } });
    expect(screen.getByText(/A free model does not reach the end of a job/)).toBeInTheDocument();
  });

  test('before the computer was read only Claude Code is offered', () => {
    setup(consentedSettings(), 'unknown');
    expect(
      within(provider('spec'))
        .getAllByRole<HTMLOptionElement>('option')
        .map((option) => option.disabled),
    ).toEqual([false, true, true]);
  });

  test('a stage already on a provider that is no longer offered keeps showing it', () => {
    setup(settingsOf({ providers: { spec: 'codex' } }));
    expect(provider('spec').value).toBe('codex');
    expect(within(provider('spec')).getByRole<HTMLOptionElement>('option', { name: 'Codex' }).disabled).toBe(false);
  });
});

describe('Codex', () => {
  test('the model is a text field with suggestions and Codex default as its placeholder', () => {
    setup();
    fireEvent.change(provider('spec'), { target: { value: 'codex' } });
    const model = screen.getByLabelText<HTMLInputElement>('Model for spec');
    expect(model.placeholder).toBe('Codex default');
    expect(model.value).toBe('');
    expect(model.getAttribute('list')).toBe('fx-codex-models');
    expect(document.querySelectorAll('#fx-codex-models option').length).toBeGreaterThan(0);
    expect(model.tagName).toBe('INPUT');
  });

  test('saves the provider and the model typed, and a blank model is Codex default', async () => {
    const api = setup();
    fireEvent.change(provider('spec'), { target: { value: 'codex' } });
    fireEvent.change(screen.getByLabelText('Model for spec'), { target: { value: 'gpt-5.5' } });
    fireEvent.change(provider('review'), { target: { value: 'codex' } });
    fireEvent.change(screen.getByLabelText('Model for review'), { target: { value: 'low' } });
    fireEvent.change(screen.getByLabelText('Model for review'), { target: { value: '  ' } });
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { providers: { spec: 'codex', review: 'codex' }, providerModels: { spec: 'gpt-5.5' } });
  });
});

describe('OpenCode', () => {
  test('the model is a button that opens the picker, and what is chosen is saved as openrouter/<id>', async () => {
    const api = setup();
    fireEvent.change(provider('approve'), { target: { value: 'opencode' } });
    const button = screen.getByRole('button', { name: 'Model for approve' });
    expect(button).toHaveTextContent('Choose a model...');
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Beta Chat' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Model for approve' })).toHaveTextContent('openrouter/beta/chat:free');
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { providers: { approve: 'opencode' }, providerModels: { approve: 'openrouter/beta/chat:free' } });
  });

  test('a long model name is cut with an ellipsis inside the button, and the whole name is its title', () => {
    const name = 'openrouter/some-lab/a-model-with-a-very-long-name-v2:free';
    setup(consentedSettings({ providers: { approve: 'opencode' }, providerModels: { approve: name } }));
    const button = screen.getByRole('button', { name: 'Model for approve' });
    expect(button).toHaveAttribute('title', name);
    expect(button.querySelector('.fx-model-button-text')).toHaveTextContent(name);
  });

  test('a button with no model chosen has no title', () => {
    setup(consentedSettings({ providers: { approve: 'opencode' } }));
    expect(screen.getByRole('button', { name: 'Model for approve' })).not.toHaveAttribute('title');
  });

  test('the picker opens on the model chosen, and one that is not an OpenRouter model has none chosen', async () => {
    setup(consentedSettings({ providers: { approve: 'opencode', review: 'opencode' }, providerModels: { approve: 'openrouter/beta/chat:free', review: 'local/other' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Model for approve' }));
    expect(await screen.findByRole('button', { name: 'Choose Beta Chat' })).toHaveTextContent('Chosen');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Model for review' }));
    expect(await screen.findByRole('button', { name: 'Choose Beta Chat' })).toHaveTextContent('Choose');
    expect(screen.getByRole('button', { name: 'Choose Beta Chat' })).not.toHaveTextContent('Chosen');
  });
});

describe('changing the provider', () => {
  test('forgets the model, which belongs to the provider it was picked for', async () => {
    const api = setup(consentedSettings({ providers: { spec: 'codex' }, providerModels: { spec: 'gpt-5.5' } }));
    expect(screen.getByLabelText<HTMLInputElement>('Model for spec').value).toBe('gpt-5.5');
    fireEvent.change(provider('spec'), { target: { value: 'claude' } });
    expect(screen.getByLabelText<HTMLSelectElement>('Model for spec').value).toBe('opus');
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { providers: {}, providerModels: {} });
  });

  test('going back to the saved provider sends nothing, whatever the order the stages were set in', async () => {
    const api = setup(consentedSettings({ providers: { spec: 'codex', intake: 'codex' } }));
    fireEvent.change(provider('intake'), { target: { value: 'claude' } });
    fireEvent.change(provider('intake'), { target: { value: 'codex' } });
    fireEvent.change(provider('approve'), { target: { value: 'codex' } });
    fireEvent.change(provider('approve'), { target: { value: 'claude' } });
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', {});
  });
});
