// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { AlertButton, AlertOptions } from 'react-native';

import { shell } from '../shell';

// React Native's Alert on a computer (react-native-web's does nothing): the
// system's message box, as on a phone it is the system's dialog.

/** The button Escape or the close box stands for: the cancel one, or the only one. */
export function dismissIndex(buttons: readonly AlertButton[]): number | null {
  const cancel = buttons.findIndex((button) => button.style === 'cancel');
  if (cancel >= 0) return cancel;
  return buttons.length === 1 ? 0 : null;
}

export default class Alert {
  static alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
    const all: AlertButton[] = buttons?.length ? buttons : [{ text: 'OK' }];
    if (!shell) {
      console.warn(title, message ?? '');
      return;
    }
    shell
      .ask({
        title,
        message,
        buttons: all.map((button) => button.text || 'OK'),
        cancel: dismissIndex(all),
        warning: all.some((button) => button.style === 'destructive'),
      })
      .then(
        (pressed) => {
          if (pressed === null) options?.onDismiss?.();
          else all[pressed]?.onPress?.();
        },
        () => {},
      );
  }
}
