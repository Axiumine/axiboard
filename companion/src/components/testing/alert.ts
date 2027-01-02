// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { jest } from '@jest/globals';
import { act } from 'react';
import { Alert, type AlertButton } from 'react-native';

/** Hears the questions asked with an alert: `text` is the last one's, `answer` taps one of its buttons. */
export function heardAlerts() {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const last = () => alert.mock.calls.at(-1);
  return {
    clear: () => alert.mockClear(),
    get text(): string {
      return last()?.[1] ?? '';
    },
    get count(): number {
      return alert.mock.calls.length;
    },
    async answer(label: string): Promise<void> {
      const button = (last()?.[2] as AlertButton[] | undefined)?.find((item) => item.text === label);
      if (!button) throw new Error(`The question has no "${label}"`);
      await act(async () => {
        button.onPress?.();
      });
    },
  };
}
