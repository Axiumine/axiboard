// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FactoryState, FactorySettings, ProviderStatus } from '../../../common/factory/types';
import { installApi, restoreApi, settingsOf } from './panels.scenarios';
import { ProviderSection } from './ProviderSection';
import { consentedSettings, statusOf } from './provider.scenarios';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function setup(settings: FactorySettings = settingsOf(), providers: ProviderStatus | 'unknown' = statusOf(), factoryAction = vi.fn().mockResolvedValue({ ok: true }), quota?: FactoryState['providerQuota']) {
  installApi({ factoryAction });
  const view = render(<ProviderSection projectId="p1" projectName="Demo" settings={settings} providers={providers === 'unknown' ? undefined : providers} quota={quota} />);
  const again = (next: ProviderStatus | undefined): void => view.rerender(<ProviderSection projectId="p1" projectName="Demo" settings={settings} providers={next} />);
  return { factoryAction, again };
}

describe('Codex', () => {
  test('says its version and how it is logged in, and offers the consent', () => {
    setup();
    expect(screen.getByText('Codex 0.9.1, logged in with a ChatGPT plan.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow Codex...' })).toBeEnabled();
  });

  test('an API key is billed per token and its quota is not measured', () => {
    setup(settingsOf(), statusOf({ codex: { available: true, version: '0.9.1', auth: 'apikey', supported: true } }));
    expect(screen.getByText(/API key: billed per token, quota not measured/)).toBeInTheDocument();
  });

  test('when it cannot run stages here it says why and cannot be allowed', () => {
    setup(settingsOf(), statusOf({ codex: { available: true, version: '0.1.0', auth: null, supported: false, why: 'Needs a newer Codex' } }));
    expect(screen.getByText('Codex 0.1.0: Needs a newer Codex')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow Codex...' })).toBeDisabled();
  });

  test('nothing can be allowed before the computer was read', () => {
    setup(settingsOf(), 'unknown');
    expect(screen.getAllByText('Not read from this computer yet.')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Allow Codex...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Offer OpenCode...' })).toBeDisabled();
  });

  test('Allow opens the dialog that says where the code goes, and I agree sends the consent', async () => {
    const { factoryAction } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Allow Codex...' }));
    expect(screen.getByRole('dialog', { name: 'Send code to Codex — Demo' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('I agree'));
    await vi.waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'provider-consent', provider: 'codex', on: true }));
  });
});

describe('OpenCode', () => {
  test('says its version, and Offer OpenCode opens its dialog', () => {
    setup();
    expect(screen.getByText('OpenCode 1.2.3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Offer OpenCode...' }));
    expect(screen.getByRole('dialog', { name: 'Offer OpenCode — Demo' })).toBeInTheDocument();
  });

  test('is not offered when it is not installed', () => {
    setup(settingsOf(), statusOf({ opencode: { available: false, version: null } }));
    expect(screen.getByRole('button', { name: 'Offer OpenCode...' })).toBeDisabled();
  });
});

describe('taking a consent back', () => {
  test('asks first, says the stages go back to Claude Code, and then sends on: false', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { factoryAction } = setup(consentedSettings());
    expect(screen.queryByRole('button', { name: 'Allow Codex...' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Codex' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/go back to Claude Code/));
    expect(factoryAction).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Codex' }));
    await vi.waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'provider-consent', provider: 'codex', on: false }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Stop offering OpenCode' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Stop offering OpenCode' }));
    await vi.waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'provider-consent', provider: 'opencode', on: false }));
  });

  test('a refusal shows its error', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    setup(consentedSettings(), statusOf(), vi.fn().mockResolvedValue({ error: 'Could not save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Codex' }));
    expect(await screen.findByText('Could not save')).toBeInTheDocument();
  });
});

describe('the OpenRouter key', () => {
  const key = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('OpenRouter key');

  test('is a password field, with Save off until something is typed, and nothing to forget', () => {
    setup();
    expect(key().type).toBe('password');
    expect(screen.getByRole('button', { name: 'Save key' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Forget key' })).toBeNull();
    expect(screen.queryByText('Saved')).toBeNull();
  });

  test('Save sends it, clears the field and shows only Saved', async () => {
    const { factoryAction } = setup();
    fireEvent.change(key(), { target: { value: ' the-key ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'provider-key', provider: 'openrouter', key: 'the-key' });
    expect(key().value).toBe('');
    expect(document.body.textContent).not.toMatch(/the-key/);
    expect(screen.getByRole('button', { name: 'Forget key' })).toBeEnabled();
  });

  test('a saved key is shown as Saved, and Forget sends null', async () => {
    const { factoryAction, again } = setup(settingsOf(), statusOf({ openrouterKey: true }));
    expect(screen.getByText('Saved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Forget key' }));
    await vi.waitFor(() => expect(screen.queryByText('Saved')).toBeNull());
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'provider-key', provider: 'openrouter', key: null });
    // The state that follows speaks for the key again.
    again(statusOf({ openrouterKey: false }));
    expect(screen.queryByText('Saved')).toBeNull();
    again(statusOf({ openrouterKey: true }));
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  test('a refusal keeps what was typed and shows its error', async () => {
    setup(settingsOf(), statusOf(), vi.fn().mockResolvedValue({ error: 'The key was refused' }));
    fireEvent.change(key(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByText('The key was refused')).toBeInTheDocument();
    expect(key().value).toBe('abc');
    expect(screen.queryByText('Saved')).toBeNull();
  });
});

describe('the quota of a provider', () => {
  const view = { sessionPercent: 12.4, weekPercent: null, resetsAt: null, pausedBy: null };

  test('is said beside the provider it is of, and nowhere else', () => {
    setup(settingsOf(), statusOf(), undefined, { codex: view });
    expect(screen.getAllByText('Quota 5h 12% · week ?')).toHaveLength(1);
    expect(document.querySelectorAll('.fx-provider-quota')).toHaveLength(1);
  });

  test('says that OpenCode is paused, and until when OpenRouter says', () => {
    setup(settingsOf(), statusOf(), undefined, { opencode: { ...view, sessionPercent: null, resetsAt: '2026-12-19T00:00:00.000Z', pausedBy: 'quota' } });
    expect(screen.getByText(/^Paused: quota used up until /)).toBeInTheDocument();
  });

  test('says nothing when there is no reading, or nothing to read', () => {
    setup(settingsOf(), statusOf(), undefined, { codex: { ...view, sessionPercent: null } });
    expect(document.querySelectorAll('.fx-provider-quota')).toHaveLength(0);
  });
});
