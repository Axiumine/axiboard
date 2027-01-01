// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's `Notification` with no desktop: what the app would show is handed to whoever draws the screen
// (Engine.onAlert), which asks the terminal (ui/alerts.ts). The engine still decides what is told and when, as in the
// desktop app, by the settings of the Notifications tab (src/main/desktop-notifications.ts).
import { EventEmitter } from 'node:events';
import type { Alert } from '../link/link';

const listeners = new Set<(alert: Alert) => void>();

/** Hears each notification that is shown. Answers how to stop. */
export function onAlert(listener: (alert: Alert) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export class Notification extends EventEmitter {
  private readonly alert: Alert;

  static isSupported(): boolean {
    return true;
  }

  constructor({ title, body }: Alert) {
    super();
    this.alert = { title, body };
  }

  show(): void {
    for (const listener of listeners) listener(this.alert);
  }

  /** What a terminal was told cannot be taken back. */
  close(): void {}
}
