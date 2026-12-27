// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

/** Settings of a project that offers OpenCode, which is off until it does. */
const offered = (over: Partial<FactorySettings> = {}): FactorySettings => settingsOf({ opencodeOffered: true, ...over });

function setup(settings: FactorySettings = offered(), providers: ProviderStatus | 'unknown' = statusOf(), factoryAction = vi.fn().mockResolvedValue({ ok: true }), quota?: FactoryState['providerQuota']) {
  installApi({ factoryAction });
  const view = render(<ProviderSection projectId="p1" projectName="Demo" settings={settings} providers={providers === 'unknown' ? undefined : providers} quota={quota} />);
  const again = (next: ProviderStatus | undefined): void => view.rerender(<ProviderSection projectId="p1" projectName="Demo" settings={settings} providers={next} />);
  return { factoryAction, again };
}

describe('the switch that offers OpenCode', () => {
  const box = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Offer OpenCode (experimental)' });

  test('is off by default, and then nothing else of OpenCode is in the section', () => {
    setup(settingsOf());
    expect(box().checked).toBe(false);
    expect(screen.getByText(/Turning it off takes back the consent below/)).toBeInTheDocument();
    for (const gone of [/OpenCode 1\.2\.3/, /Allow OpenCode/, /OpenRouter key/, /Save key/, /Not installed/]) expect(screen.queryByText(gone)).toBeNull();
    expect(screen.queryByLabelText('OpenRouter key')).toBeNull();
    expect(document.querySelectorAll('input')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Allow Codex...' })).toBeInTheDocument();
  });

  test('turning it on sends the offer, and shows OpenCode once the project says it is offered', async () => {
    const { factoryAction } = setup(settingsOf());
    fireEvent.click(box());
    await vi.waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'opencode-offered', on: true }));
  });

  test('turning it off asks only when OpenCode is in use, says the stages go back to Claude Code, and then sends on: false', async () => {
    const idle = setup(offered());
    fireEvent.click(box());
    await vi.waitFor(() => expect(idle.factoryAction).toHaveBeenCalledWith('p1', { op: 'opencode-offered', on: false }));
    document.body.innerHTML = '';
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const used = setup(offered({ providers: { spec: 'opencode' } }));
    fireEvent.click(box());
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/go back to Claude Code/));
    expect(used.factoryAction).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(box());
    await vi.waitFor(() => expect(used.factoryAction).toHaveBeenCalledWith('p1', { op: 'opencode-offered', on: false }));
  });

  test('a consent already given counts as use, and a refusal shows its error', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    setup(offered({ providerConsents: { opencode: '2026-12-18T10:00:00.000Z' } }), statusOf(), vi.fn().mockResolvedValue({ error: 'Could not save' }));
    fireEvent.click(box());
    expect(confirm).toHaveBeenCalled();
    expect(await screen.findByText('Could not save')).toBeInTheDocument();
  });
});

describe('Codex', () => {
  test('says its version and how it is logged in, and offers the consent', () => {
    setup();
    expect(screen.getByText('Codex 0.9.1, logged in with a ChatGPT plan.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow Codex...' })).toBeEnabled();
  });

  test('an API key is billed per token and its quota is not measured', () => {
    setup(offered(), statusOf({ codex: { available: true, version: '0.9.1', auth: 'apikey', supported: true } }));
    expect(screen.getByText(/API key: billed per token, quota not measured/)).toBeInTheDocument();
  });

  test('when it cannot run stages here it says why and cannot be allowed', () => {
    setup(offered(), statusOf({ codex: { available: true, version: '0.1.0', auth: null, supported: false, why: 'Needs a newer Codex' } }));
    expect(screen.getByText('Codex 0.1.0: Needs a newer Codex')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow Codex...' })).toBeDisabled();
  });

  test('nothing can be allowed before the computer was read', () => {
    setup(offered(), 'unknown');
    expect(screen.getAllByText('Not read from this computer yet.')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Allow Codex...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Allow OpenCode...' })).toBeDisabled();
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
  test('says its version, and Allow opens its dialog', () => {
    setup();
    expect(screen.getByText('OpenCode 1.2.3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Allow OpenCode...' }));
    expect(screen.getByRole('dialog', { name: 'Send code through OpenCode — Demo' })).toBeInTheDocument();
  });

  test('is not offered when it is not installed', () => {
    setup(offered(), statusOf({ opencode: { available: false, version: null } }));
    expect(screen.getByRole('button', { name: 'Allow OpenCode...' })).toBeDisabled();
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
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Revoke OpenCode' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Revoke OpenCode' }));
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

  test('a saved key that this computer cannot read is said so, and is replaced by saving it again', async () => {
    const { factoryAction } = setup(offered(), statusOf({ openrouterKey: true, openrouterKeyUnreadable: true }));
    expect(screen.getByText(/Saved, but this computer cannot read it/)).toHaveAttribute('role', 'status');
    expect(screen.queryByText('Saved')).toBeNull();
    expect(key().placeholder).toBe('Replace the saved key');
    fireEvent.change(key(), { target: { value: 'again' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.queryByText(/cannot read it/)).toBeNull();
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'provider-key', provider: 'openrouter', key: 'again' });
  });

  test('a saved key is shown as Saved, and Forget sends null', async () => {
    const { factoryAction, again } = setup(offered(), statusOf({ openrouterKey: true }));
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

  /** A request that answers when the test says so: the keychain of the computer waiting for the user. */
  function waiting() {
    let answer: (value: object) => void = () => undefined;
    const pending = new Promise<object>((resolve) => {
      answer = resolve;
    });
    return { factoryAction: vi.fn(() => pending), answer };
  }
  const permission = /may ask for your permission in a window of its own/;

  test('while the save has no answer the button says Saving... and is off, and a line says the computer may ask for permission', async () => {
    const { factoryAction, answer } = waiting();
    setup(offered(), statusOf(), factoryAction);
    expect(screen.queryByText(permission)).toBeNull();
    fireEvent.change(key(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    const button = await screen.findByRole('button', { name: 'Saving...' });
    expect(button).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save key' })).toBeNull();
    expect(screen.getByText(permission)).toHaveAttribute('role', 'status');
    // The rest of the tab is usable: the Codex consent and the OpenCode switch are not held back.
    expect(screen.getByRole('checkbox', { name: 'Offer OpenCode (experimental)' })).toBeEnabled();
    answer({ ok: true });
    expect(await screen.findByRole('button', { name: 'Save key' })).toBeDisabled();
    expect(screen.queryByText(permission)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Saving...' })).toBeNull();
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  test('a save the keychain refuses ends Saving... and shows the error', async () => {
    const { factoryAction, answer } = waiting();
    setup(offered(), statusOf(), factoryAction);
    fireEvent.change(key(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await screen.findByRole('button', { name: 'Saving...' });
    answer({ error: 'The system did not allow it' });
    expect(await screen.findByText('The system did not allow it')).toBeInTheDocument();
    expect(screen.queryByText(permission)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save key' })).toBeEnabled();
  });

  test('a refusal does not stay on screen while the next save waits: the error comes back only if the new answer is one too', async () => {
    const second = waiting();
    const { answer } = second;
    const answers = [() => Promise.resolve({ error: 'The system did not allow it' }), second.factoryAction];
    const factoryAction = vi.fn(() => (answers.shift() ?? second.factoryAction)());
    setup(offered(), statusOf(), factoryAction);
    fireEvent.change(key(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await screen.findByText('The system did not allow it')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await screen.findByRole('button', { name: 'Saving...' });
    expect(screen.getByText(permission)).toBeInTheDocument();
    expect(screen.queryByText('The system did not allow it')).toBeNull();
    answer({ error: 'Still refused' });
    expect(await screen.findByText('Still refused')).toBeInTheDocument();
    expect(screen.queryByText('The system did not allow it')).toBeNull();
  });

  test('Forget key is not a save: it says nothing of permission, and is off while it waits', async () => {
    const { factoryAction, answer } = waiting();
    setup(offered(), statusOf({ openrouterKey: true }), factoryAction);
    fireEvent.click(screen.getByRole('button', { name: 'Forget key' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Forget key' })).toBeDisabled());
    expect(screen.queryByText(permission)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save key' })).toBeDisabled();
    answer({ ok: true });
    await vi.waitFor(() => expect(screen.queryByText('Saved')).toBeNull());
  });

  test('leaving the tab and coming back shows the true state, not a Saving... that nobody waits for', async () => {
    const { factoryAction, answer } = waiting();
    const first = setup(offered(), statusOf(), factoryAction);
    fireEvent.change(key(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await screen.findByRole('button', { name: 'Saving...' });
    cleanup();
    expect(first.factoryAction).toHaveBeenCalledTimes(1);
    // The state that arrived while away says the key is kept.
    setup(offered(), statusOf({ openrouterKey: true }));
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save key' })).toBeDisabled();
    expect(screen.queryByText(permission)).toBeNull();
    expect(key().value).toBe('');
    // The answer of the first request arrives late, to a form that is gone.
    answer({ ok: true });
    await Promise.resolve();
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  test('a refusal keeps what was typed and shows its error', async () => {
    setup(offered(), statusOf(), vi.fn().mockResolvedValue({ error: 'The key was refused' }));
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
    setup(offered(), statusOf(), undefined, { codex: view });
    expect(screen.getAllByText('Quota 5h 12% · week ?')).toHaveLength(1);
    expect(document.querySelectorAll('.fx-provider-quota')).toHaveLength(1);
  });

  test('says that OpenCode is paused, and until when OpenRouter says', () => {
    setup(offered(), statusOf(), undefined, { opencode: { ...view, sessionPercent: null, resetsAt: '2026-12-19T00:00:00.000Z', pausedBy: 'quota' } });
    expect(screen.getByText(/^Paused: quota used up until /)).toBeInTheDocument();
  });

  test('says nothing when there is no reading, or nothing to read', () => {
    setup(offered(), statusOf(), undefined, { codex: { ...view, sessionPercent: null } });
    expect(document.querySelectorAll('.fx-provider-quota')).toHaveLength(0);
  });
});
