// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ClientSpec, ExternalAppsState, NewClient } from '../external-apps';

/** The part of window.api for the apps outside Axiboard (src/main/ipc/external-apps.ts). For this computer's windows only. */
export interface ExternalAppsApi {
  getExternalApps(): Promise<ExternalAppsState>;
  setExternalAppsOn(isOn: boolean): Promise<ExternalAppsState>;
  addExternalApp(spec: ClientSpec): Promise<NewClient | { error: string }>;
  updateExternalApp(id: string, spec: ClientSpec): Promise<{ ok: true } | { error: string }>;
  /** A new token: the one the app has stops working. */
  renewExternalApp(id: string): Promise<NewClient | { error: string }>;
  removeExternalApp(id: string): Promise<{ ok: boolean }>;
  /** The switch, an app or its last use changed: read the state again. */
  onExternalAppsChanged: (callback: () => void) => () => void;
}
