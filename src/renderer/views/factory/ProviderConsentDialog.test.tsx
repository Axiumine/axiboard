// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { installApi, restoreApi } from './panels.scenarios';
import { showProviderConsentDialog } from './ProviderConsentDialog';
import { deferred } from './provider.scenarios';
import { PROVIDER_CONSENT } from '../../../../shared/src/factory-provider-text';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
});

function open(provider: 'codex' | 'opencode', factoryAction = vi.fn().mockResolvedValue({ ok: true })) {
  installApi({ factoryAction });
  showProviderConsentDialog({ projectId: 'p1', projectName: 'Demo', provider });
  return factoryAction;
}

const agree = (): HTMLButtonElement => screen.getByText<HTMLButtonElement>('I agree');

describe('the dialog', () => {
  test('says where the code of the project goes, point by point, without asking for a name', () => {
    open('codex');
    expect(screen.getByRole('dialog', { name: 'Send code to Codex — Demo' })).toBeInTheDocument();
    for (const point of PROVIDER_CONSENT.codex.points) expect(screen.getByText(point)).toBeInTheDocument();
    expect(screen.getByText(/What they read goes to OpenAI/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Project name')).toBeNull();
  });

  test('OpenCode says it goes to the provider of each model, and that free models have no guarantee', () => {
    open('opencode');
    expect(screen.getByRole('dialog', { name: 'Send code through OpenCode — Demo' })).toBeInTheDocument();
    expect(screen.getByText(/provider of each model you choose/)).toBeInTheDocument();
    expect(screen.getByText(/data policy is not guaranteed/)).toBeInTheDocument();
  });
});

describe('I agree', () => {
  test('sends the consent of the provider and closes the dialog', async () => {
    const factoryAction = open('opencode');
    fireEvent.click(agree());
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'provider-consent', provider: 'opencode', on: true });
  });

  test('a refusal stays open with its error', async () => {
    const factoryAction = open('codex', vi.fn().mockResolvedValue({ error: 'Codex is not installed' }));
    fireEvent.click(agree());
    expect(await screen.findByText('Codex is not installed')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(factoryAction).toHaveBeenCalledTimes(1);
  });

  test('is off while the request is on its way, and Cmd+Enter then does nothing', async () => {
    const pending = deferred<unknown>();
    const factoryAction = open('codex', vi.fn().mockReturnValue(pending.promise));
    fireEvent.click(agree());
    expect(agree().disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    expect(factoryAction).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve({ ok: true });
      await pending.promise;
    });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('Cancel closes it without sending anything', () => {
    const factoryAction = open('codex');
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(factoryAction).not.toHaveBeenCalled();
  });
});
