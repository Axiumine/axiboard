// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of the mobile app access (RemoteAccess.tsx): the state of each way in from the Internet, setting one up or removing it,
// the port, removing a paired device, and the pairing link.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { RemoteAccessController, RemoteAccessDialog, setupRemoteAccess } from './RemoteAccess';
import type { Status } from './RemoteAccess';

vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<Record<string, unknown>>()), confirmOnTarget: vi.fn(() => true) }));

import { confirmOnTarget } from '../../ui/overlay-target';
import { must } from '../../../../testing/must';

const NOW = Date.UTC(2026, 0, 1, 15, 30);
const OFF: Status = { enabled: false, running: false, port: 8787, error: null, clients: [], paired: 0, tunnels: {} };
const ON: Status = { ...OFF, enabled: true, running: true, paired: 1, clients: [{ id: 'd1' }] };
const TABLET = { id: 'd1', name: 'Demo <tablet>', pairedAt: NOW - 3 * 86_400_000, lastSeenAt: NOW - 2 * 3_600_000 };
const PHONE = { id: 'd2', name: 'Demo phone', pairedAt: NOW - 60_000 };
const pairing = (extra: Record<string, unknown> = {}) => ({ qrSvg: '<svg class="qr"></svg>', expiresAt: NOW + 125_000, addresses: ['192.0.2.10', '192.0.2.11'], port: 8787, ...extra });

const api = {
  setRemoteAccessEnabled: vi.fn<(on: boolean) => Promise<Status>>(),
  listRemoteDevices: vi.fn<() => Promise<unknown[]>>(),
  onRemoteAccessStatus: vi.fn(),
  remoteAccessStatus: vi.fn<() => Promise<Status>>(),
  startRemotePairing: vi.fn<(asLink?: boolean) => Promise<unknown>>(),
  setRemoteAccessPort: vi.fn<(port: number) => Promise<unknown>>(),
  setupRemoteTunnel: vi.fn<(provider: string, values: Record<string, string>) => Promise<unknown>>(),
  removeRemoteTunnel: vi.fn<(provider: string, values: Record<string, string>) => Promise<unknown>>(),
  revokeRemoteDevice: vi.fn<(id: string) => Promise<unknown[]>>(),
  cancelRemotePairing: vi.fn(),
  writeClipboard: vi.fn<(text: string) => Promise<unknown>>(() => Promise.resolve()),
};

let controller: RemoteAccessController | null = null;
const live = (): RemoteAccessController => {
  if (!controller) throw new Error('not set up');
  return controller;
};
const flush = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};

/** The dialog of a controller on the page, open, over `status` and `devices`. */
async function openDialog(status: Status, devices: unknown[] = [TABLET]): Promise<void> {
  api.remoteAccessStatus.mockResolvedValue(status);
  api.listRemoteDevices.mockResolvedValue(devices);
  const button = document.createElement('button');
  button.id = 'remote-access-devices-btn';
  const count = document.createElement('span');
  count.className = 'remote-access-count';
  button.append(count);
  document.body.replaceChildren(button);
  const made = setupRemoteAccess();
  if (!made) throw new Error('no header');
  controller = made;
  render(<RemoteAccessDialog controller={made} />);
  await flush();
  act(() => {
    made.open();
  });
  await flush();
}

const row = (provider: string): HTMLElement => must(document.querySelector<HTMLElement>(`.remote-tunnel[data-provider="${provider}"]`));
const stateText = (provider: string): string => row(provider).querySelector('.remote-tunnel-state')?.textContent ?? '';
const click = async (element: Element | null): Promise<void> => {
  if (!element) throw new Error('nothing to click');
  await act(async () => {
    fireEvent.click(element);
    await vi.advanceTimersByTimeAsync(0);
  });
};
const typeInto = (key: string, value: string): void => {
  fireEvent.change(must(document.querySelector<HTMLInputElement>(`.remote-tunnel-form input[data-key="${key}"]`)), { target: { value } });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.mocked(confirmOnTarget).mockReturnValue(true);
  api.setRemoteAccessEnabled.mockImplementation((on) => Promise.resolve(on ? ON : OFF));
  api.startRemotePairing.mockResolvedValue(pairing());
  api.revokeRemoteDevice.mockResolvedValue([]);
  Object.assign(window, { api });
});

afterEach(() => {
  act(() => {
    if (controller?.dialog) controller.close();
  });
  controller = null;
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

describe('the state of each way in from the Internet', () => {
  test('not set up, with an error, with an address, connecting, not running, and waiting for access', async () => {
    await openDialog(OFF);
    const c = live();
    c.status = { ...OFF, tunnels: {} };
    expect(c.tunnelState('cloudflare')).toEqual({ text: 'Not set up', cls: '' });
    c.status = { ...OFF, tunnels: { cloudflare: { configured: true, error: 'DNS failed' } } };
    expect(c.tunnelState('cloudflare')).toEqual({ text: 'DNS failed', cls: 'error' });
    c.status = { ...OFF, tunnels: { cloudflare: { configured: true, url: 'wss://phone.example.com' } } };
    expect(c.tunnelState('cloudflare')).toEqual({ text: 'phone.example.com', cls: 'on' });
    c.status = { ...OFF, tunnels: { cloudflare: { configured: true, running: true } } };
    expect(c.tunnelState('cloudflare')).toEqual({ text: 'Connecting…', cls: '' });
    c.status = { ...ON, tunnels: { cloudflare: { configured: true } } };
    expect(c.tunnelState('cloudflare').text).toBe('Not running');
    c.status = { ...OFF, tunnels: { cloudflare: { configured: true } } };
    expect(c.tunnelState('cloudflare').text).toBe('Runs while access is on');
    c.status = { ...OFF };
    delete c.status.tunnels;
    expect(c.tunnelState('ngrok').text).toBe('Not set up');
  });

  test('the dialog shows each way and the buttons that fit its state', async () => {
    await openDialog({ ...ON, tunnels: { cloudflare: { configured: true, url: 'wss://phone.example.com' } } });
    expect(stateText('cloudflare')).toBe('phone.example.com');
    expect(row('cloudflare').querySelectorAll('button')).toHaveLength(2);
    expect(row('cloudflare').querySelector('[data-action="setup"]')?.textContent).toBe('Change…');
    expect(stateText('ngrok')).toBe('Not set up');
    expect(row('ngrok').querySelectorAll('button')).toHaveLength(1);
    expect(row('ngrok').querySelector('[data-action="setup"]')?.textContent).toBe('Set up…');
  });
});

describe('setting up and removing a way in', () => {
  test('the form of Cloudflare asks for the token, the domain and the name, and Cancel closes it', async () => {
    await openDialog(ON);
    await click(row('cloudflare').querySelector('[data-action="setup"]'));
    expect(document.querySelectorAll('.remote-tunnel-form input')).toHaveLength(3);
    expect(document.querySelector<HTMLInputElement>('.remote-tunnel-form input[data-key="apiToken"]')?.type).toBe('password');
    expect(document.activeElement).toBe(document.querySelector('.remote-tunnel-form input'));
    expect(row('cloudflare').querySelector('button')).toBeNull();
    await click(document.querySelector('.remote-tunnel-cancel'));
    expect(document.querySelector('.remote-tunnel-form')).toBeNull();
    expect(live().dialog?.tunnelForm).toBeNull();
  });

  test('changing a set up address starts from its name and domain', async () => {
    await openDialog({ ...ON, tunnels: { cloudflare: { configured: true, hostname: 'phone.example.com' } } });
    await click(row('cloudflare').querySelector('[data-action="setup"]'));
    expect(document.querySelector<HTMLInputElement>('input[data-key="name"]')?.value).toBe('phone');
    expect(document.querySelector<HTMLInputElement>('input[data-key="domain"]')?.value).toBe('example.com');
  });

  test('a way with no address yet, or removing, starts empty', async () => {
    await openDialog({ ...ON, tunnels: { cloudflare: { configured: true } } });
    await click(row('cloudflare').querySelector('[data-action="remove"]'));
    expect(document.querySelectorAll('.remote-tunnel-form input')).toHaveLength(1);
    expect(document.querySelector<HTMLInputElement>('input[data-key="apiToken"]')?.value).toBe('');
    expect(document.querySelector('.remote-tunnel-submit')?.textContent).toBe('Remove');
  });

  test('submitting with an error shows it and keeps the form and what was typed', async () => {
    api.setupRemoteTunnel.mockResolvedValue({ error: 'A token is needed.' });
    await openDialog(ON);
    await click(row('cloudflare').querySelector('[data-action="setup"]'));
    typeInto('domain', 'example.com');
    await click(document.querySelector('.remote-tunnel-submit'));
    expect(api.setupRemoteTunnel).toHaveBeenCalledWith('cloudflare', expect.objectContaining({ domain: 'example.com' }));
    expect(document.querySelector('.remote-tunnel-error')?.textContent).toBe('A token is needed.');
    expect(document.querySelector<HTMLInputElement>('input[data-key="domain"]')?.value).toBe('example.com');
  });

  test('submitting with Enter in a field, while it works the button says so, then the form closes and the status is kept', async () => {
    let finish!: (value: unknown) => void;
    api.setupRemoteTunnel.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openDialog(ON);
    await click(row('cloudflare').querySelector('[data-action="setup"]'));
    typeInto('apiToken', 'secret');
    await act(async () => {
      fireEvent.keyDown(must(document.querySelector('input[data-key="apiToken"]')), { key: 'Enter' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(document.querySelector('.remote-tunnel-submit')?.textContent).toBe('Working…');
    expect(document.querySelector<HTMLButtonElement>('.remote-tunnel-submit')?.disabled).toBe(true);
    await act(async () => {
      finish({ status: { cloudflare: { configured: true, url: 'wss://new.example.com' } } });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(document.querySelector('.remote-tunnel-form')).toBeNull();
    expect(stateText('cloudflare')).toBe('new.example.com');
    fireEvent.keyDown(document.body, { key: 'Enter' });
  });

  test('another key in a field does not submit', async () => {
    await openDialog(ON);
    await click(row('cloudflare').querySelector('[data-action="setup"]'));
    await act(async () => {
      fireEvent.keyDown(must(document.querySelector('input[data-key="apiToken"]')), { key: 'a' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.setupRemoteTunnel).not.toHaveBeenCalled();
  });

  test('removing Cloudflare sends the token typed, or none', async () => {
    api.removeRemoteTunnel.mockResolvedValue({ status: {} });
    await openDialog({ ...ON, tunnels: { cloudflare: { configured: true } } });
    await click(row('cloudflare').querySelector('[data-action="remove"]'));
    await click(document.querySelector('.remote-tunnel-submit'));
    expect(api.removeRemoteTunnel).toHaveBeenCalledWith('cloudflare', { apiToken: '' });
    expect(stateText('cloudflare')).toBe('Not set up');
  });

  test('removing ngrok asks first, and does nothing when the answer is no', async () => {
    api.removeRemoteTunnel.mockResolvedValue({ status: {} });
    await openDialog({ ...ON, tunnels: { ngrok: { configured: true } } });
    vi.mocked(confirmOnTarget).mockReturnValue(false);
    await click(row('ngrok').querySelector('[data-action="remove"]'));
    expect(api.removeRemoteTunnel).not.toHaveBeenCalled();
    vi.mocked(confirmOnTarget).mockReturnValue(true);
    await click(row('ngrok').querySelector('[data-action="remove"]'));
    expect(api.removeRemoteTunnel).toHaveBeenCalledWith('ngrok', {});
    expect(document.querySelector('.remote-tunnel-form')).toBeNull();
  });

  test('setting up ngrok asks for the token and the optional domain', async () => {
    await openDialog(ON);
    await click(row('ngrok').querySelector('[data-action="setup"]'));
    expect(document.querySelectorAll('.remote-tunnel-form input')).toHaveLength(2);
    expect(document.querySelector('.remote-tunnel-submit')?.textContent).toBe('Set up');
  });
});

describe('drawing the dialog again', () => {
  test('with no dialog open there is nothing to draw', async () => {
    await openDialog(ON);
    act(() => {
      live().close();
    });
    act(() => {
      live().paint();
    });
    expect(live().dialog).toBeNull();
  });

  test('a focused button of the open form is not a field to keep the focus on', async () => {
    await openDialog(ON);
    await click(row('cloudflare').querySelector('[data-action="setup"]'));
    const cancel = document.querySelector<HTMLElement>('.remote-tunnel-cancel');
    cancel?.focus();
    act(() => {
      live().paint();
    });
    expect(live().dialog?.focusKey).toBeNull();
    document.querySelector<HTMLInputElement>('.remote-tunnel-form input[data-key="domain"]')?.focus();
    act(() => {
      live().paint();
    });
    expect(live().dialog?.focusKey).toBe('domain');
  });
});

describe('the port', () => {
  test('a port main refuses shows why; a port it takes is the new one and ends the pairing', async () => {
    await openDialog(ON);
    const input = must(document.querySelector<HTMLInputElement>('.remote-port-input'));
    expect(input.value).toBe('8787');
    api.setRemoteAccessPort.mockResolvedValueOnce({ error: 'Port out of range.' });
    input.value = '80';
    await click(document.querySelector('.remote-port-btn'));
    expect(api.setRemoteAccessPort).toHaveBeenCalledWith(80);
    expect(screen.getByText('Port out of range.')).toBeInTheDocument();
    api.setRemoteAccessPort.mockResolvedValueOnce({ ...ON, port: 9000 });
    must(document.querySelector<HTMLInputElement>('.remote-port-input')).value = '9000';
    await click(document.querySelector('.remote-port-btn'));
    expect(screen.getByText('Port set to 9000.')).toBeInTheDocument();
    expect(live().status.port).toBe(9000);
  });

  test('a status with no port leaves the field empty', async () => {
    await openDialog({ ...ON, port: null });
    expect(must(document.querySelector<HTMLInputElement>('.remote-port-input')).value).toBe('');
  });
});

describe('the paired devices', () => {
  test('each device with when it was paired and last seen, and which one is connected', async () => {
    await openDialog(ON, [TABLET, PHONE]);
    const devices = [...document.querySelectorAll('.remote-device')];
    expect(devices).toHaveLength(2);
    const [tablet, phone] = [must(devices[0]), must(devices[1])];
    expect(tablet.textContent).toContain('Demo <tablet>');
    expect(tablet.querySelector('.remote-device-live')?.textContent).toBe('connected');
    expect(tablet.querySelector('.remote-device-meta')?.textContent).toContain(', now');
    expect(phone.querySelector('.remote-device-live')).toBeNull();
    expect(phone.querySelector('.remote-device-meta')?.textContent).toContain('never connected');
    await openDialogAgain(OFF, [TABLET]);
    expect(document.querySelector('.remote-device-meta')?.textContent).toContain('last seen');
  });

  test('no device says so', async () => {
    await openDialog(ON, []);
    expect(screen.getByText('No devices paired yet.')).toBeInTheDocument();
  });

  test('removing a device asks first, and does nothing when the answer is no or the device is gone', async () => {
    await openDialog(ON, [TABLET]);
    vi.mocked(confirmOnTarget).mockReturnValue(false);
    await click(document.querySelector('.remote-revoke-btn'));
    expect(api.revokeRemoteDevice).not.toHaveBeenCalled();
    await act(async () => {
      await live().revoke('nobody');
    });
    expect(api.revokeRemoteDevice).not.toHaveBeenCalled();
    vi.mocked(confirmOnTarget).mockReturnValue(true);
    await click(document.querySelector('.remote-revoke-btn'));
    expect(api.revokeRemoteDevice).toHaveBeenCalledWith('d1');
    expect(screen.getByText('No devices paired yet.')).toBeInTheDocument();
  });

  test('the switch of the dialog turns access off and clears its message', async () => {
    await openDialog(ON, []);
    const open = live().dialog;
    if (!open) throw new Error('not open');
    open.message = 'old';
    await click(document.querySelector('.remote-dialog-switch'));
    expect(api.setRemoteAccessEnabled).toHaveBeenCalledWith(false);
    expect(document.querySelector('.remote-message')).toBeNull();
  });

  test('Add a device starts pairing, and Close closes the dialog', async () => {
    await openDialog(ON, []);
    await click(document.querySelector('.remote-pair-btn'));
    expect(document.querySelector('.remote-qr .qr')).not.toBeNull();
    expect(screen.getByText('This computer: 192.0.2.10, 192.0.2.11, port 8787')).toBeInTheDocument();
    expect(document.querySelector('.remote-pair-btn')).toBeNull();
    await click(screen.getByText('Close'));
    expect(live().dialog).toBeNull();
  });

  test('a code reachable from the Internet says where', async () => {
    api.startRemotePairing.mockResolvedValue(pairing({ routes: { cloudflare: 'wss://phone.example.com', ngrok: 'wss://x.ngrok.example' } }));
    await openDialog(ON, []);
    await click(document.querySelector('.remote-pair-btn'));
    expect(screen.getByText('From the Internet: phone.example.com, x.ngrok.example')).toBeInTheDocument();
  });
});

describe('the pairing link', () => {
  const link = 'axiboard://pair?d=ZGVtbw';

  test('a code with a link offers to copy it, and the copy says so', async () => {
    await openDialog(ON, []);
    api.startRemotePairing.mockResolvedValueOnce(pairing({ link: 'axiboard://pair?d=first' }));
    await click(document.querySelector('.remote-pair-btn'));
    api.startRemotePairing.mockResolvedValueOnce(pairing({ link, expiresAt: NOW + 600_000 }));
    await click(document.querySelector('.remote-copy-link-btn'));
    expect(api.startRemotePairing).toHaveBeenLastCalledWith(true);
    expect(api.writeClipboard).toHaveBeenCalledWith(link);
    expect(screen.getByText(/^Link copied\./)).toBeInTheDocument();
  });

  test('a link that cannot be made, or an answer without one, ends the pairing with the reason', async () => {
    await openDialog(ON, []);
    api.startRemotePairing.mockResolvedValueOnce(pairing({ link }));
    await click(document.querySelector('.remote-pair-btn'));
    api.startRemotePairing.mockResolvedValueOnce({ error: 'no route' });
    await click(document.querySelector('.remote-copy-link-btn'));
    expect(screen.getByText('no route')).toBeInTheDocument();
    api.startRemotePairing.mockResolvedValueOnce(pairing({ link }));
    await click(document.querySelector('.remote-pair-btn'));
    api.startRemotePairing.mockResolvedValueOnce(pairing());
    await click(document.querySelector('.remote-copy-link-btn'));
    expect(live().dialog?.pairing).toBeNull();
    expect(api.writeClipboard).not.toHaveBeenCalled();
  });

  test('a copy that comes after the dialog changed is dropped', async () => {
    await openDialog(ON, []);
    api.startRemotePairing.mockResolvedValueOnce(pairing({ link }));
    await click(document.querySelector('.remote-pair-btn'));
    let finish!: (value: unknown) => void;
    api.startRemotePairing.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const copying = live().copyLink();
    act(() => {
      live().close();
    });
    finish(pairing({ link, expiresAt: NOW + 600_000 }));
    await act(async () => {
      await copying;
    });
    expect(api.writeClipboard).not.toHaveBeenCalled();
  });

  test('without a dialog or a link there is nothing to copy', async () => {
    await openDialog(ON, []);
    await act(async () => {
      await live().copyLink();
    });
    expect(api.startRemotePairing).not.toHaveBeenCalled();
    act(() => {
      live().close();
    });
    await act(async () => {
      await live().copyLink();
    });
    expect(api.writeClipboard).not.toHaveBeenCalled();
  });
});

/** Opens the dialog again over another status and device list. */
async function openDialogAgain(status: Status, devices: unknown[]): Promise<void> {
  act(() => {
    live().close();
  });
  cleanup();
  await openDialog(status, devices);
}
