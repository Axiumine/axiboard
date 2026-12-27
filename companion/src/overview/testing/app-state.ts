// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { AppState, type AppStateStatus } from 'react-native';
import { jest } from '@jest/globals';

/** The app in front, until the mocks are restored; `goes` takes it to the background and back. */
export function fakeAppState() {
  let listeners: ((state: AppStateStatus) => void)[] = [];
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, listener: (state: AppStateStatus) => void) => {
    listeners.push(listener);
    return {
      remove: () => {
        listeners = listeners.filter((one) => one !== listener);
      },
    };
  }) as unknown as typeof AppState.addEventListener);
  return {
    goes: (state: AppStateStatus): void => {
      AppState.currentState = state;
      for (const listener of listeners) listener(state);
    },
    /** How many listen. */
    count: () => listeners.length,
  };
}
