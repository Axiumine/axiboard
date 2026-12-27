// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert, BackHandler, type AlertButton, type AlertOptions } from 'react-native';
import { jest } from '@jest/globals';

import type { Project } from '@/projects/model';
import type { ProjectTab } from '@/projects/tabs';
import type { OverviewPage } from '../action-run';

// A project and the page of its Overview for the tests, and what the app asks and tells in its dialogs.

export const session = (sessionId: string, more: Record<string, unknown> = {}) => ({ sessionId, name: sessionId, projectPath: '/work/shop', ...more });

export const projectOf = (more: Record<string, unknown> = {}): Project =>
  ({
    id: 'p',
    name: 'Shop',
    root: '/work/shop',
    status: 'active',
    snoozedUntil: null,
    defaultCwd: null,
    folders: [
      { path: '/work/api', mode: 'in-place' },
      { path: '/work/shop/site', mode: 'in-place' },
    ],
    tracks: [{ id: 't1', name: 'Cart', status: 'active', cwd: null, cli: null, sessions: [session('s2')] }],
    schedules: [],
    sessions: [session('s1')],
    ...more,
  }) as unknown as Project;

const TABS: readonly ProjectTab[] = ['overview', 'session', 'plan', 'todos', 'files', 'git', 'hg', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings'];

/** What an action finds of its page; `isInView` is what the page says at that moment. */
export function pageOf(more: Partial<OverviewPage> = {}) {
  return Object.assign(
    {
      project: projectOf(),
      tabs: TABS,
      hasSessions: true,
      selectTab: jest.fn<OverviewPage['selectTab']>(),
      openSession: jest.fn<OverviewPage['openSession']>(),
      isInView: jest.fn<OverviewPage['isInView']>(() => true),
      start: jest.fn<OverviewPage['start']>(),
      choose: jest.fn<OverviewPage['choose']>(),
    },
    more,
  );
}

type Told = { title: string; message: string | undefined; buttons: readonly AlertButton[]; options: AlertOptions | undefined };

/** The dialogs of the app, from now until the mocks are restored. */
export function hearAlerts() {
  const told: Told[] = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons, options) => {
    told.push({ title: title ?? '', message: message ?? undefined, buttons: buttons ?? [], options });
  });
  const last = () => told.at(-1);
  return {
    told,
    /** The title of each, with what it says. */
    texts: () => told.map(({ title, message }) => (message ? `${title}: ${message}` : title)),
    buttons: () => last()?.buttons.map(({ text }) => text) ?? [],
    /** Presses a button of the last one. */
    press: (text: string): void => {
      const button = last()?.buttons.find((one) => one.text === text);
      if (!button) throw new Error(`No button “${text}” in the dialog`);
      button.onPress?.();
    },
    /** Closes the last one with the back button of Android. */
    dismiss: (): void => last()?.options?.onDismiss?.(),
  };
}

/** Who hears the back button of Android, from now until the mocks are restored. */
export function hearBack() {
  type Handler = Parameters<typeof BackHandler.addEventListener>[1];
  let handlers: Handler[] = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    handlers.push(handler);
    return {
      remove: () => {
        handlers = handlers.filter((one) => one !== handler);
      },
    };
  });
  return {
    count: () => handlers.length,
    /** The last one that came hears it first. */
    press: () => handlers.at(-1)?.({} as Parameters<Handler>[0]),
  };
}
