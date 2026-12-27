// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { showConsentDialog } from './ConsentDialog';
import { AUTOPILOT_POINTS, MERGE_POINTS, MERGE_RISKS } from '../../../../shared/src/factory-consent-text';
import { installApi, restoreApi } from './panels.scenarios';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
});

function open(what: Parameters<typeof showConsentDialog>[0]['what'], factoryAction = vi.fn().mockResolvedValue({ ok: true })) {
  installApi({ factoryAction });
  showConsentDialog({ projectId: 'p1', projectName: 'Demo', what });
  return factoryAction;
}

const agree = (): HTMLButtonElement => screen.getByText<HTMLButtonElement>('I agree');

describe('what the user agrees to', () => {
  test('enable lists the permissions without asking for a name', () => {
    open('enable');
    expect(screen.getByRole('dialog', { name: 'Turn on the factory — Demo' })).toBeInTheDocument();
    expect(screen.getByText(/without asking for permission prompts/)).toBeInTheDocument();
    expect(screen.getByText(/strong deterrent, not a sandbox/)).toBeInTheDocument();
    expect(screen.getByText(/never the usual credential files/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Project name')).toBeNull();
    expect(agree().disabled).toBe(false);
  });

  test('autopilot lists its six points', () => {
    open('autopilot');
    expect(AUTOPILOT_POINTS).toHaveLength(6);
    for (const point of AUTOPILOT_POINTS) expect(screen.getByText(point)).toBeInTheDocument();
  });

  test('merge and unprotected say what they allow', () => {
    open('merge');
    expect(screen.getByText(/after the checks pass twice/)).toBeInTheDocument();
    for (const point of MERGE_POINTS) expect(screen.getByText(point)).toBeInTheDocument();
    expect(screen.queryByText(/10 jobs/)).toBeNull();
    document.body.innerHTML = '';
    open('unprotected');
    expect(screen.getByText(/cannot prevent it/)).toBeInTheDocument();
  });
});

describe('the risks of merging alone', () => {
  test('the consent that allows it explains them, under their title, as the level dialog does', () => {
    open('merge');
    expect(screen.getByText('The risks')).toBeInTheDocument();
    for (const point of MERGE_RISKS.points) expect(screen.getByText(point)).toBeInTheDocument();
  });

  test('the other consents have no such block', () => {
    open('autopilot');
    expect(screen.queryByText('The risks')).toBeNull();
  });
});

describe('agreeing', () => {
  test('enable sends the consent and closes', async () => {
    const factoryAction = open('enable');
    fireEvent.click(agree());
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'consent', what: 'enable' });
  });

  test('merge waits for the name, then sends it', async () => {
    const factoryAction = open('merge');
    expect(agree().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Dem' } });
    expect(agree().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Demo' } });
    expect(agree().disabled).toBe(false);
    fireEvent.click(agree());
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'consent', what: 'merge', typed: 'Demo' });
  });

  test('a refusal stays on screen with its error', async () => {
    const factoryAction = open('autopilot', vi.fn().mockResolvedValue({ error: 'No consent here.' }));
    fireEvent.click(agree());
    expect(await screen.findByText('No consent here.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(factoryAction).toHaveBeenCalledTimes(1);
  });
});

describe('the keys and Cancel', () => {
  test('Escape and Cancel close', () => {
    open('enable');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    open('enable');
    fireEvent.click(screen.getByText('Cancel'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  test('Cmd+Enter agrees, but a name still to type does not', async () => {
    const factoryAction = open('merge');
    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    expect(factoryAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Demo' } });
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(factoryAction).toHaveBeenCalledTimes(1);
  });

  test('another key does nothing', () => {
    const factoryAction = open('enable');
    fireEvent.keyDown(document, { key: 'Enter' });
    fireEvent.keyDown(document, { key: 'a' });
    expect(factoryAction).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
