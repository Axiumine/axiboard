// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Management pages drawn from a controller's snapshot, for their tests: a host that keeps what it was asked, a
// controller with the snapshot a test gives, and a canned window.api.
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { need } from './need-value';
import { partly } from './stand-in';
import type { WindowApi } from '../src/common/ipc/types';
import { pageDeps } from '../src/renderer/views/actions/page-deps';
import { ManageController } from '../src/renderer/views/actions/manage/controller';
import type { Entry, ManageHost, ManagePage, ManageSnapshot, Notice } from '../src/renderer/views/actions/manage/types';

const realRelative = pageDeps.prRelative;
const realMenu = pageDeps.showContextMenu;

export function makeHost(canWrite = true) {
  const log: string[] = [];
  const notices: (Notice | null)[] = [];
  const host: ManageHost = {
    projectId: 'p1',
    repoPath: '/repo',
    remote: () => null,
    canWrite: () => canWrite,
    setNotice: (notice) => {
      notices.push(notice);
    },
    setRate: () => {},
    loaded: () => {},
    setDialogOpen: (open) => {
      log.push(`dialog ${open}`);
    },
    refreshSoon: () => {
      log.push('refresh');
    },
    openRun: (page) => {
      log.push(`run ${JSON.stringify(page)}`);
    },
    retry: () => {
      log.push('retry');
    },
    openGitHubPage: (page) => {
      log.push(`github ${page}`);
    },
    openLink: (act, target) => {
      log.push(`${act} ${JSON.stringify(target)}`);
    },
  };
  return { host, log, notices };
}

export const entry = <T,>(patch: Partial<Entry<T>> = {}): Entry<T> => ({ data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0, ...patch });

/** A controller whose snapshot is the given one (the page is drawn from the snapshot alone). */
export function controllerWith(canWrite: boolean, patch: Partial<ManageSnapshot> & { page?: ManagePage }) {
  const fixture = makeHost(canWrite);
  const controller = new ManageController(fixture.host, patch.page ?? 'caches');
  // What the controller really holds (a dialog it shows), with the page's data the test gives.
  const real = controller.getSnapshot;
  vi.spyOn(controller, 'getSnapshot').mockImplementation(() => ({ ...real(), ...patch }));
  return { ...fixture, controller, snap: controller.getSnapshot() };
}

export let calls: { name: string; args: unknown[] }[];
export let answers: Record<string, (...args: unknown[]) => unknown>;

/** A canned window.api and the day of every relative time, set up for each test and taken back after it. */
export function manageLifecycle(): void {
  beforeEach(() => {
    calls = [];
    answers = {};
    window.api = new Proxy(partly<WindowApi>({}), {
      get: (_target, name: string) => {
        return name in answers
          ? (...args: unknown[]) => {
              calls.push({ name, args });
              return Promise.resolve(need(answers[name], 'answer')(...args));
            }
          : undefined;
      },
    });
    pageDeps.prRelative = () => '2 days ago';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    pageDeps.prRelative = realRelative;
    pageDeps.showContextMenu = realMenu;
    Reflect.deleteProperty(window, 'api');
  });
}
