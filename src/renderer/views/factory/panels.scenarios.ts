// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Factory components' tests share: settings, state and work items to start from, and a fake window.api.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { defaultFactorySettings } from '../../../common/factory/settings';
import type { FactorySettings, FactoryState, WorkItem } from '../../../common/factory/types';
import type { FactoryApi } from '../../../common/ipc/factory-api';
import { partly } from '../../../../testing/stand-in';

export const settingsOf = (over: Partial<FactorySettings> = {}): FactorySettings => ({ ...defaultFactorySettings(), ...over });

/** Settings as an older store holds them: with none of the machine room, the highest concurrency and the Gantt switch. */
export function storedSettingsOf(over: Partial<FactorySettings> = {}): FactorySettings {
  const settings = settingsOf(over);
  delete settings.maxConcurrency;
  delete settings.resources;
  delete settings.gantt;
  return settings;
}

export function stateOf(over: Partial<FactoryState> = {}, settings: Partial<FactorySettings> = {}): FactoryState {
  return {
    projectId: 'p1',
    settings: settingsOf(settings),
    paused: false,
    jobs: [],
    marks: [],
    quota: null,
    running: 0,
    startedToday: 0,
    ...over,
  };
}

export function itemOf(over: Partial<WorkItem> = {}): WorkItem {
  const source = over.source ?? 'todo';
  return { key: `${source}:1`, source, id: '1', title: 'An item', body: '', provenance: { trusted: true }, ...over };
}

type Calls = { [K in keyof FactoryApi]?: Mock<(...args: never[]) => unknown> };

/** Put a fake window.api in place: the calls given, and nothing else. Call restoreApi() after the test. */
export function installApi(calls: Calls): Required<Calls> {
  Object.assign(window, { api: calls });
  // jsdom has no scrollIntoView, which a composer calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  return partly<Required<Calls>>(calls);
}

export function restoreApi(): void {
  Reflect.deleteProperty(window, 'api');
}
