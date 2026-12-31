// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions › Apps outside Axiboard: the switch, the addresses, the apps
// with what each may do, and the dialogs that add one, change it and give it a token.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ClientSpec, ExternalAppsState, ExternalClient, NewClient } from '../../../common/external-apps';

const fns = vi.hoisted(() => ({ confirm: vi.fn<(text: string) => boolean>(), openRemoteAccess: vi.fn() }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), confirmOnTarget: fns.confirm }));
vi.mock('../remote-access/island', () => ({ openRemoteAccess: fns.openRemoteAccess }));

import { ExternalAppsSection } from './ExternalAppsSection';

const PHONE: ExternalClient = { id: 'c1', name: 'Phone', level: 'read', readsContent: false, everyProject: true, projectIds: [], createdAt: 0, lastUsedAt: null };
const WEB: ExternalClient = { id: 'c2', name: 'Web', level: 'start', readsContent: true, everyProject: false, projectIds: ['p1'], createdAt: 0, lastUsedAt: Date.now() };
const CLOUD = { tunnel: 'cloudflare', url: 'https://axiboard.example.com/mcp', isUp: true } as const;
const NGROK = { tunnel: 'ngrok', url: 'https://demo.example.net/mcp', isUp: false } as const;
const STATE: ExternalAppsState = {
  isOn: true,
  hasRemoteAccess: true,
  addresses: [CLOUD],
  clients: [],
  projects: [
    { id: 'p1', name: 'Shop' },
    { id: 'p2', name: 'Blog' },
  ],
};

type Answer<T> = Promise<T | { error: string }>;
const api = {
  getExternalApps: vi.fn<() => Promise<ExternalAppsState>>(),
  setExternalAppsOn: vi.fn<(isOn: boolean) => Promise<ExternalAppsState>>(),
  addExternalApp: vi.fn<(spec: ClientSpec) => Answer<NewClient>>(),
  updateExternalApp: vi.fn<(id: string, spec: ClientSpec) => Answer<{ client: ExternalClient }>>(),
  renewExternalApp: vi.fn<(id: string) => Answer<NewClient>>(),
  removeExternalApp: vi.fn<(id: string) => Promise<{ ok: true }>>(),
  writeClipboard: vi.fn(),
  onExternalAppsChanged: vi.fn<(listener: () => void) => () => void>(() => () => undefined),
  onRemoteAccessStatus: vi.fn<(listener: () => void) => () => void>(() => () => undefined),
};
const settle = (): Promise<void> =>
  act(async () => {
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  });
const show = async (state: Partial<ExternalAppsState> = {}): Promise<void> => {
  api.getExternalApps.mockResolvedValue({ ...STATE, ...state });
  render(<ExternalAppsSection />);
  await settle();
};
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const has = (text: string | RegExp): boolean => screen.queryByText(text) !== null;
const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('.gg-dialog');

beforeEach(() => {
  vi.clearAllMocks();
  fns.confirm.mockReturnValue(true);
  Reflect.set(window, 'api', api);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

test('off, it is only the switch; turned on, it shows what the main process answers', async () => {
  await show({ isOn: false });
  const toggle = screen.getByRole<HTMLInputElement>('switch');
  expect([toggle.checked, toggle.disabled, has('No app yet.')]).toEqual([false, false, false]);
  api.setExternalAppsOn.mockResolvedValue(STATE);
  fireEvent.click(toggle);
  await settle();
  expect(api.setExternalAppsOn).toHaveBeenCalledWith(true);
  expect([toggle.checked, has('No app yet.'), has(CLOUD.url), has('It answers now.'), has('Mobile access…')]).toEqual([true, true, true, true, false]);
});

test('before the answer, and in a page without the call, the switch cannot be used', async () => {
  Reflect.set(window, 'api', {});
  render(<ExternalAppsSection />);
  await settle();
  expect(screen.getByRole<HTMLInputElement>('switch').disabled).toBe(true);
});

test('an answer that comes after the pane is closed changes nothing', async () => {
  api.getExternalApps.mockResolvedValue(STATE);
  render(<ExternalAppsSection />).unmount();
  await settle();
  expect(document.body.textContent).toBe('');
});

test('it is read again when the apps or the tunnels change', async () => {
  await show();
  for (const [event, clients] of [
    [api.onExternalAppsChanged, [PHONE]],
    [api.onRemoteAccessStatus, [PHONE, WEB]],
  ] as const) {
    api.getExternalApps.mockResolvedValue({ ...STATE, clients: [...clients] });
    act(() => {
      event.mock.lastCall?.[0]();
    });
    await settle();
    expect(screen.getAllByRole('button', { name: /^Edit: / })).toHaveLength(clients.length);
  }
});

test('the addresses are copied; without one that answers, it leads to Mobile access', async () => {
  await show({ hasRemoteAccess: false, addresses: [CLOUD, NGROK] });
  await press('Copy the address through ngrok');
  expect(api.writeClipboard).toHaveBeenCalledWith(NGROK.url);
  expect([has(/^It does not answer now/), has(/^Mobile access is off/)]).toEqual([true, true]);
  await press('Mobile access…');
  expect(fns.openRemoteAccess).toHaveBeenCalledTimes(1);
  cleanup();
  await show({ addresses: [] });
  expect(has(/^An app needs an address on the Internet/)).toBe(true);
});

test('each app says what it may do, what it sees and when it was last used', async () => {
  await show({ clients: [PHONE, WEB, { ...WEB, id: 'c3', name: 'Two', projectIds: ['p1', 'p2'], readsContent: false }] });
  expect(has('Read · every project · never used')).toBe(true);
  expect(has(/^Read, plan and start · reads what was said · 1 project · last used /)).toBe(true);
  expect(has(/^Read, plan and start · 2 projects · last used /)).toBe(true);
});

test('an app is added with what was chosen, then its address and token are shown once', async () => {
  await show();
  await press('Add an app…');
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Web' } });
  const level = screen.getByLabelText('What it may do');
  fireEvent.change(level, { target: { value: 'start' } });
  fireEvent.change(level, { target: { value: 'nothing of these' } });
  for (const label of ['Read what was said in sessions', 'Shop', 'Blog', 'Shop']) fireEvent.click(screen.getByLabelText(label));
  api.addExternalApp.mockResolvedValueOnce({ error: 'There is an app with this name already.' });
  await press('Add');
  expect(dialog()?.textContent).toContain('There is an app with this name already.');
  api.addExternalApp.mockResolvedValueOnce({ client: WEB, token: 'axb_demo' });
  await press('Add');
  expect(api.addExternalApp).toHaveBeenLastCalledWith({ name: 'Web', level: 'start', readsContent: true, everyProject: false, projectIds: ['p2'] });
  expect(has('Connect Web')).toBe(true);
  await press('Copy: Value of the Authorization header');
  expect(api.writeClipboard).toHaveBeenLastCalledWith('Bearer axb_demo');
  expect(screen.getByRole('button', { name: 'Copy: Value of the Authorization header' }).textContent).toBe('Copied');
  await press('Copy: In Claude Code, on another computer');
  expect(api.writeClipboard).toHaveBeenLastCalledWith(`claude mcp add --transport http my-axiboard ${CLOUD.url} --header "Authorization: Bearer axb_demo"`);
  await press('Done');
  expect(dialog()).toBeNull();
});

test('an app is changed, or left as it is', async () => {
  await show({ clients: [WEB] });
  await press('Edit: Web');
  await press('Cancel');
  expect([dialog(), api.updateExternalApp.mock.calls.length]).toEqual([null, 0]);
  await press('Edit: Web');
  fireEvent.click(screen.getByLabelText('Every project, also those you add later'));
  expect(screen.queryByLabelText('Shop')).toBeNull();
  api.updateExternalApp.mockResolvedValue({ client: WEB });
  await press('Save');
  const { name, level, readsContent, projectIds } = WEB;
  expect(api.updateExternalApp).toHaveBeenCalledWith('c2', expect.objectContaining({ name, level, readsContent, projectIds, everyProject: true }));
  expect(dialog()).toBeNull();
});

test('a new token is given only after a yes, and says why when it cannot be', async () => {
  await show({ clients: [WEB], addresses: [] });
  fns.confirm.mockReturnValueOnce(false);
  await press('New token: Web');
  expect(api.renewExternalApp).not.toHaveBeenCalled();
  api.renewExternalApp.mockResolvedValueOnce({ error: 'This app is not there any more.' });
  await press('New token: Web');
  expect(screen.getByRole('alert').textContent).toBe('This app is not there any more.');
  api.renewExternalApp.mockResolvedValueOnce({ client: WEB, token: 'axb_new' });
  await press('New token: Web');
  expect(screen.queryByRole('alert')).toBeNull();
  const shown = within(dialog() ?? document.body);
  expect([shown.queryByText('Bearer axb_new') !== null, shown.queryByText(/^There is no address yet/) !== null, shown.queryByText('In Claude Code, on another computer')]).toEqual([true, true, null]);
});

test('the token goes with an address that answers, else with the first one', async () => {
  api.renewExternalApp.mockResolvedValue({ client: WEB, token: 'axb_new' });
  for (const [addresses, url] of [
    [[NGROK, CLOUD], CLOUD.url],
    [[NGROK], NGROK.url],
  ] as const) {
    await show({ clients: [WEB], addresses: [...addresses] });
    await press('New token: Web');
    await press('Copy: Address');
    expect(api.writeClipboard).toHaveBeenLastCalledWith(url);
    cleanup();
  }
});

test('an app is removed only after a yes', async () => {
  await show({ clients: [WEB] });
  fns.confirm.mockReturnValueOnce(false);
  await press('Remove: Web');
  expect(api.removeExternalApp).not.toHaveBeenCalled();
  api.removeExternalApp.mockResolvedValue({ ok: true });
  await press('Remove: Web');
  expect(api.removeExternalApp).toHaveBeenCalledWith('c2');
});
