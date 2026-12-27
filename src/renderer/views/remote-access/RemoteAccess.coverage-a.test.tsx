// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mobile app access controller (RemoteAccess.tsx): what it says of the access, the header button and the dot, the switch,
// opening the dialog and pairing, the countdown of a code, and closing.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { RemoteAccessController, RemoteAccessDialog, setupRemoteAccess } from './RemoteAccess';
import type { Status } from './RemoteAccess';
import { must } from '../../../../testing/must';

const NOW = Date.UTC(2026, 0, 1, 15, 30);
const OFF: Status = { enabled: false, running: false, port: 8787, error: null, clients: [], paired: 0, tunnels: {} };
const ON: Status = { ...OFF, enabled: true, running: true, paired: 2, clients: [{ id: 'd1' }, { id: 'd1' }, { id: 'd2' }] };
const pairing = (extra: Record<string, unknown> = {}) => ({ qrSvg: '<svg></svg>', expiresAt: NOW + 125_000, addresses: ['192.0.2.10'], port: 8787, ...extra });

type Handler<T> = (value: T) => void;
const api = {
  setRemoteAccessEnabled: vi.fn<(on: boolean) => Promise<Status>>(),
  listRemoteDevices: vi.fn<() => Promise<unknown[]>>(),
  onRemoteAccessStatus: vi.fn<(handler: Handler<Status>) => unknown>(),
  remoteAccessStatus: vi.fn<() => Promise<Status>>(),
  startRemotePairing: vi.fn<(asLink?: boolean) => Promise<unknown>>(),
  cancelRemotePairing: vi.fn(),
  writeClipboard: vi.fn<(text: string) => Promise<unknown>>(() => Promise.resolve()),
};

let controller: RemoteAccessController | null = null;

function page(withSwitch = true, withExpand = true): void {
  document.body.replaceChildren();
  const add = (id: string, inner?: string): void => {
    const button = document.createElement('button');
    button.id = id;
    if (inner) {
      const count = document.createElement('span');
      count.className = inner;
      button.append(count);
    }
    document.body.append(button);
  };
  if (withSwitch) add('remote-access-switch');
  add('remote-access-devices-btn', 'remote-access-count');
  if (withExpand) add('sidebar-expand-btn');
}
const byId = (id: string): HTMLElement => must(document.getElementById(id));
const lastHandler = <T,>(mock: Mock<(handler: Handler<T>) => unknown>): Handler<T> => {
  const handler = mock.mock.lastCall?.[0];
  if (typeof handler !== 'function') throw new Error('no handler');
  return handler;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  page();
  api.remoteAccessStatus.mockResolvedValue(OFF);
  api.listRemoteDevices.mockResolvedValue([]);
  api.setRemoteAccessEnabled.mockImplementation((on) => Promise.resolve(on ? ON : OFF));
  api.startRemotePairing.mockResolvedValue(pairing());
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

const flush = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};
/** The controller on the page, with its dialog drawn when it opens. */
const make = async (status: Status = OFF): Promise<RemoteAccessController> => {
  api.remoteAccessStatus.mockResolvedValue(status);
  const made = setupRemoteAccess();
  if (!made) throw new Error('no header');
  controller = made;
  render(<RemoteAccessDialog controller={made} />);
  await flush();
  return made;
};
/** The controller `make` set up. */
const live = (): RemoteAccessController => {
  if (!controller) throw new Error('not set up');
  return controller;
};

describe('setting up on the page', () => {
  test('a page without the button has no controller', () => {
    document.body.innerHTML = '';
    expect(setupRemoteAccess()).toBeNull();
  });

  test('a page without the switch or the expand button still sets up', async () => {
    page(false, false);
    await make(ON);
    expect(byId('remote-access-devices-btn').classList.contains('on')).toBe(true);
    expect(document.querySelector('.remote-access-dot')).toBeNull();
  });

  test('the status main sends is shown at once', async () => {
    await make();
    act(() => {
      lastHandler<Status>(api.onRemoteAccessStatus)(ON);
    });
    expect(byId('remote-access-switch').classList.contains('on')).toBe(true);
    expect(byId('remote-access-switch').getAttribute('aria-checked')).toBe('true');
  });
});

describe('what the access says', () => {
  test('off, on with the devices connected, and on with none', async () => {
    await make();
    expect(live().describe()).toBe('Off');
    live().status = ON;
    expect(live().describe()).toBe('On, port 8787, 2 devices connected');
    live().status = { ...ON, clients: [{ id: 'd1' }] };
    expect(live().describe()).toBe('On, port 8787, 1 device connected');
    live().status = { ...ON, clients: [] };
    expect(live().describe()).toBe('On, port 8787');
  });

  test('a failure to start, or a port in use that it keeps trying', async () => {
    await make();
    live().status = { ...OFF, enabled: true, error: 'port 8787 already in use' };
    expect(live().describe()).toBe('waiting: port 8787 already in use, trying again every few seconds');
    live().status = { ...OFF, enabled: true, error: 'no network' };
    expect(live().describe()).toBe('Could not start: no network');
    expect(live().failed()).toBe(true);
  });

  test('the header shows the count of devices connected of those paired, and the dot', async () => {
    await make(ON);
    expect(document.querySelector('.remote-access-count')?.textContent).toBe('2/2');
    expect(byId('remote-access-devices-btn').title).toBe('Mobile app: 2 of 2 devices connected');
    expect(document.querySelector('.remote-access-dot')?.className).toBe('remote-access-dot on connected');
    act(() => {
      lastHandler<Status>(api.onRemoteAccessStatus)({ ...ON, clients: [] });
    });
    expect(document.querySelector('.remote-access-count')?.classList.contains('none-connected')).toBe(true);
    expect(document.querySelector('.remote-access-dot')?.className).toBe('remote-access-dot on');
    act(() => {
      lastHandler<Status>(api.onRemoteAccessStatus)({ ...ON, paired: 0 });
    });
    expect(document.querySelector('.remote-access-count')?.textContent).toBe('');
    expect(byId('remote-access-devices-btn').title).toContain('Mobile app access: On');
    act(() => {
      lastHandler<Status>(api.onRemoteAccessStatus)({ ...OFF, enabled: true, error: 'boom' });
    });
    expect(byId('remote-access-switch').classList.contains('error')).toBe(true);
    expect(document.querySelector('.remote-access-dot')?.className).toBe('remote-access-dot');
  });
});

describe('the switch', () => {
  test('turning it on with no device paired opens the dialog and starts pairing', async () => {
    await make();
    await act(async () => {
      byId('remote-access-switch').click();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.setRemoteAccessEnabled).toHaveBeenCalledWith(true);
    expect(live().dialog).not.toBeNull();
    await flush();
    expect(api.startRemotePairing).toHaveBeenCalled();
    expect(live().dialog?.pairing).not.toBeNull();
  });

  test('turning it on with devices paired, or turning it off, opens nothing', async () => {
    api.listRemoteDevices.mockResolvedValue([{ id: 'd1', name: 'Phone', pairedAt: NOW }]);
    await make();
    await act(async () => {
      byId('remote-access-switch').click();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(live().dialog).toBeNull();
    api.setRemoteAccessEnabled.mockResolvedValue(OFF);
    await act(async () => {
      byId('remote-access-switch').click();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(live().dialog).toBeNull();
  });

  test('turning it on while the dialog is open does not open another', async () => {
    await make();
    act(() => {
      live().open();
    });
    await flush();
    const open = live().dialog;
    await act(async () => {
      byId('remote-access-switch').click();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(live().dialog?.devices).toBe(open?.devices ?? live().dialog?.devices);
    expect(api.startRemotePairing).not.toHaveBeenCalled();
  });

  test('a second press while the first is working is ignored', async () => {
    await make();
    const first = live().setEnabled(true);
    await live().setEnabled(true);
    await first;
    expect(api.setRemoteAccessEnabled).toHaveBeenCalledTimes(1);
  });
});

describe('opening the dialog and pairing', () => {
  test('opening lists the devices; opening again does nothing, or pairs when asked to', async () => {
    await make(ON);
    act(() => {
      live().open();
    });
    await flush();
    expect(live().dialog?.devices).toEqual([]);
    act(() => {
      live().open();
    });
    expect(api.startRemotePairing).not.toHaveBeenCalled();
    act(() => {
      live().open({ pair: true });
    });
    await flush();
    expect(api.startRemotePairing).toHaveBeenCalledTimes(1);
  });

  test('pairing is asked for when access is on, and says why not when it is off', async () => {
    await make();
    act(() => {
      live().open();
    });
    await flush();
    await act(async () => {
      await live().pair();
    });
    expect(api.startRemotePairing).not.toHaveBeenCalled();
    live().status = ON;
    await act(async () => {
      await live().pair();
    });
    expect(api.startRemotePairing).toHaveBeenCalledTimes(1);
  });

  test('pairing turns the access on first; when it cannot, the dialog says so', async () => {
    api.setRemoteAccessEnabled.mockResolvedValue({ ...OFF, enabled: true, error: 'no network' });
    await make();
    act(() => {
      live().open();
    });
    await flush();
    await act(async () => {
      await live().startPairing();
    });
    expect(live().dialog?.message).toBe('Could not start: no network');
    expect(api.startRemotePairing).not.toHaveBeenCalled();
  });

  test('a code that cannot be made says why; a code shows its address and its time', async () => {
    await make(ON);
    act(() => {
      live().open();
    });
    await flush();
    api.startRemotePairing.mockResolvedValueOnce({ error: 'not running' });
    await act(async () => {
      await live().startPairing();
    });
    expect(live().dialog?.pairing).toBeNull();
    expect(live().dialog?.message).toBe('not running');
    await act(async () => {
      await live().startPairing();
    });
    expect(live().dialog?.message).toBe('');
    expect(document.querySelector('.remote-pair-expiry')?.textContent).toBe('2:05');
  });

  test('the countdown ticks every second and the code expires', async () => {
    await make(ON);
    act(() => {
      live().open({ pair: true });
    });
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(document.querySelector('.remote-pair-expiry')?.textContent).toBe('2:04');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(130_000);
    });
    expect(live().dialog?.pairing).toBeNull();
    expect(live().dialog?.message).toBe('The pairing code expired.');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
  });

  test('the tick without a pairing or a box does nothing', async () => {
    await make(ON);
    act(() => {
      live().open();
    });
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(live().dialog?.pairing).toBeNull();
    const open = live().dialog;
    if (!open) throw new Error('not open');
    open.pairing = { qrSvg: '', expiresAt: NOW + 60_000, addresses: [], port: 1, knownIds: new Set() };
    live().box = null;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(live().dialog?.pairing).not.toBeNull();
  });

  test('a device list that comes after the dialog was closed changes nothing', async () => {
    let finish!: (list: unknown[]) => void;
    api.listRemoteDevices.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await make(ON);
    act(() => {
      live().open({ pair: true });
    });
    act(() => {
      live().close();
    });
    await act(async () => {
      finish([{ id: 'x', name: 'X', pairedAt: NOW }]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(live().dialog).toBeNull();
    expect(api.startRemotePairing).not.toHaveBeenCalled();
  });
});

describe('a device that pairs, and closing', () => {
  test('a new device on the list ends the pairing and is named', async () => {
    await make(ON);
    act(() => {
      live().open({ pair: true });
    });
    await flush();
    api.listRemoteDevices.mockResolvedValue([{ id: 'new', name: 'New phone', pairedAt: NOW }]);
    await act(async () => {
      await live().refresh();
    });
    expect(live().dialog?.pairing).toBeNull();
    expect(live().dialog?.message).toBe('Paired with New phone.');
  });

  test('the same devices keep the pairing, and access turned off ends it', async () => {
    await make(ON);
    act(() => {
      live().open({ pair: true });
    });
    await flush();
    await act(async () => {
      await live().refresh();
    });
    expect(live().dialog?.pairing).not.toBeNull();
    live().status = OFF;
    await act(async () => {
      await live().refresh();
    });
    expect(live().dialog?.pairing).toBeNull();
  });

  test('a list that comes after closing changes nothing', async () => {
    await make(ON);
    act(() => {
      live().open();
    });
    await flush();
    const d = live().dialog;
    let finish!: (list: unknown[]) => void;
    api.listRemoteDevices.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const refreshing = live().refresh();
    act(() => {
      live().close();
    });
    finish([]);
    await act(async () => {
      await refreshing;
    });
    expect(live().dialog).toBeNull();
    expect(d?.devices).toEqual([]);
  });

  test('closing stops the pairing and the countdown, and closing without a dialog is harmless', async () => {
    await make(ON);
    act(() => {
      live().open({ pair: true });
    });
    await flush();
    act(() => {
      live().close();
    });
    expect(api.cancelRemotePairing).toHaveBeenCalledTimes(1);
    expect(live().dialog).toBeNull();
    act(() => {
      live().close();
    });
    expect(api.cancelRemotePairing).toHaveBeenCalledTimes(2);
  });

  test('Escape closes it, other keys do not', async () => {
    await make(ON);
    act(() => {
      live().open();
    });
    await flush();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    });
    expect(live().dialog).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(live().dialog).toBeNull();
  });

  test('opening the dialog twice in a row keeps one listener for Escape', async () => {
    await make(ON);
    act(() => {
      live().open();
    });
    act(() => {
      live().close();
    });
    act(() => {
      live().open();
    });
    await flush();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(live().dialog).toBeNull();
  });
});
