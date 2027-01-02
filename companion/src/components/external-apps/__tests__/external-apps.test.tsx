// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Apps outside Axiboard from a device: the switch, what each app may do, and a token that is shown once, here alone.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap, type } from '@/agents/testing/knowledge-actions';
import { textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import type { ExternalAppsState, ExternalClient } from '@axiboard/shared/external-apps';
import { ExternalAppsSection } from '../ExternalAppsSection';

const mockCopy = jest.fn<(text: string) => Promise<boolean>>(async () => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

const TOKEN = 'axb_secret';
const URL = 'https://axiboard.example.com/mcp';
const WEB: ExternalClient = { id: 'c1', name: 'Claude web', level: 'plan', readsContent: true, everyProject: false, projectIds: ['shop'], createdAt: 1, lastUsedAt: null };
let state: ExternalAppsState;
let says: string;

beforeEach(() => {
  newDesktop();
  mockCopy.mockClear();
  state = {
    isOn: true,
    hasRemoteAccess: true,
    addresses: [{ tunnel: 'cloudflare', url: URL, isUp: true }],
    clients: [WEB],
    projects: [
      { id: 'shop', name: 'Shop' },
      { id: 'app', name: 'App' },
    ],
  };
  says = '';
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.find(({ text }) => text === says)?.onPress?.());
  desktop.methods.add('get-external-apps');
  Object.assign(desktop.answers, {
    'get-external-apps': () => state,
    'set-external-apps-on': () => state,
    'add-external-app': () => ({ name: 'Phone', token: TOKEN }),
    'update-external-app': () => ({ ok: true }),
    'renew-external-app': () => ({ name: 'Claude web', token: TOKEN }),
    'remove-external-app': () => ({ ok: true }),
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<ExternalAppsSection />);

describe('the switch', () => {
  it('lets the apps in, and hides them while it is off', async () => {
    state = { ...state, isOn: false };
    const screen = await open();
    expect(shows(screen, 'Claude web')).toBe(false);
    state = { ...state, isOn: true };
    await tap(screen, 'Let other apps use Axiboard');
    expect(asked('set-external-apps-on')).toEqual([[true]]);
    expect(shows(screen, 'Claude web')).toBe(true);
    desktop.answers['set-external-apps-on'] = () => Promise.reject(new Error('The connection was lost'));
    await tap(screen, 'Let other apps use Axiboard');
    expect(shows(screen, 'The connection was lost')).toBe(true);
  });

  it('is not there with an older computer', async () => {
    desktop.methods.clear();
    expect(textsOf(await open())).toEqual([]);
  });
});

describe('the addresses', () => {
  it('are those of the tunnels, to copy, with whether they answer', async () => {
    state.addresses = [...state.addresses, { tunnel: 'ngrok', url: 'https://demo.ngrok.app/mcp', isUp: false }];
    const screen = await open();
    for (const text of ['Address through Cloudflare', 'It answers now.', 'Address through ngrok', 'It does not answer now: the tunnel is not running.']) expect(shows(screen, text)).toBe(true);
    await tap(screen, 'Copy the address through Cloudflare');
    expect(mockCopy).toHaveBeenCalledWith(URL);
  });

  it('are set up at the computer', async () => {
    state.addresses = [];
    expect(shows(await open(), 'An app needs an address on the Internet: set up Cloudflare or ngrok at the computer, in Mobile access.')).toBe(true);
  });
});

describe('an app', () => {
  it('is added with what it may do, and its token is shown once and kept nowhere', async () => {
    const screen = await open();
    await tap(screen, 'Add an app…');
    await type(screen, 'Name', 'Phone');
    await tap(screen, 'Read, plan and start');
    await tap(screen, 'Read what was said in sessions');
    await tap(screen, 'App');
    await tap(screen, 'Shop');
    await tap(screen, 'Shop');
    await tap(screen, 'Add');
    expect(asked('add-external-app')).toEqual([[{ name: 'Phone', level: 'start', readsContent: true, everyProject: false, projectIds: ['app'] }]]);
    expect(shows(screen, 'sheet: Connect Phone')).toBe(true);
    await tap(screen, 'Copy: Value of the Authorization header');
    expect(mockCopy).toHaveBeenLastCalledWith(`Bearer ${TOKEN}`);
    await tap(screen, 'Copy: In Claude Code, on another computer');
    expect(mockCopy).toHaveBeenLastCalledWith(`claude mcp add --transport http my-axiboard ${URL} --header "Authorization: Bearer ${TOKEN}"`);
    expect(
      JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((query) => query.state.data),
      ),
    ).not.toContain(TOKEN);
    await tap(screen, 'Close sheet');
    expect(textsOf(screen).join('\n')).not.toContain(TOKEN);
  });

  it('may see every project, and says why it cannot be saved', async () => {
    desktop.answers['add-external-app'] = () => ({ error: 'Give the app a name.' });
    const screen = await open();
    await tap(screen, 'Add an app…');
    await tap(screen, 'Every project, also those you add later');
    expect(shows(screen, 'App')).toBe(false);
    await tap(screen, 'Add');
    expect(shows(screen, 'Give the app a name.')).toBe(true);
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'sheet: Add an app')).toBe(false);
  });

  it('is changed as it is, with no new token', async () => {
    const screen = await open();
    expect(shows(screen, 'Read and plan · reads what was said · 1 project · never used')).toBe(true);
    await tap(screen, 'Edit: Claude web');
    desktop.answers['update-external-app'] = () => ({ error: 'Another app has this name.' });
    await tap(screen, 'Save');
    expect(shows(screen, 'Another app has this name.')).toBe(true);
    desktop.answers['update-external-app'] = () => ({ ok: true });
    await tap(screen, 'Save');
    expect(asked('update-external-app').at(-1)).toEqual(['c1', { name: 'Claude web', level: 'plan', readsContent: true, everyProject: false, projectIds: ['shop'] }]);
    expect(shows(screen, 'sheet: Edit the app')).toBe(false);
  });

  it('gets a new token after a yes, and the sheet warns before the token is lost', async () => {
    state.addresses = [];
    state.clients = [{ ...WEB, everyProject: true, lastUsedAt: Date.now() }];
    const screen = await open();
    says = 'Cancel';
    await tap(screen, 'New token: Claude web');
    expect(asked('renew-external-app')).toEqual([]);
    says = 'New token';
    await tap(screen, 'New token: Claude web');
    expect(shows(screen, `Bearer ${TOKEN}`)).toBe(true);
    expect(shows(screen, 'Address')).toBe(false);
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'You have not copied the token. Done closes this all the same, and then only a new token helps.')).toBe(true);
    await tap(screen, 'Close sheet');
    expect(shows(screen, `Bearer ${TOKEN}`)).toBe(false);
  });

  it('says why it got none, and is removed after a yes', async () => {
    desktop.answers['renew-external-app'] = () => ({ error: 'This app is not in the list any more.' });
    const screen = await open();
    says = 'New token';
    await tap(screen, 'New token: Claude web');
    expect(shows(screen, 'This app is not in the list any more.')).toBe(true);
    says = 'Remove';
    await tap(screen, 'Remove: Claude web');
    expect(asked('remove-external-app')).toEqual([['c1']]);
    desktop.answers['remove-external-app'] = () => Promise.reject('gone');
    await tap(screen, 'Remove: Claude web');
    expect(shows(screen, 'gone')).toBe(true);
    expect(await press(screen, 'Close sheet')).toBe(false);
  });
});
