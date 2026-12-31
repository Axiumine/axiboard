// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask of the unattended work (common/ipc/agents-unattended-api.d.ts). Every value of a window is checked
// here or by what it is handed to.

import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import type { AgentUnattendedApi } from '../../common/ipc/agents-unattended-api';

/** The same calls as the windows make, answered by the app (app/unattended-wiring.ts). */
export type UnattendedHandlers = {
  [Name in Exclude<keyof AgentUnattendedApi, 'onUnattendedChanged'>]: (...args: unknown[]) => ReturnType<AgentUnattendedApi[Name]> | Awaited<ReturnType<AgentUnattendedApi[Name]>>;
};

const CHANNELS: Readonly<Record<keyof UnattendedHandlers, string>> = {
  getUnattendedSettings: 'get-unattended-settings',
  saveUnattendedSettings: 'save-unattended-settings',
  getAgentUsage: 'get-agent-usage',
  setAgentWeeklyLimit: 'set-agent-weekly-limit',
  getUnattendedState: 'get-unattended-state',
  cancelSessionWait: 'cancel-session-wait',
  getContinueAt: 'get-continue-at',
  continueAtReset: 'continue-at-reset',
  getHandOverChoices: 'get-hand-over-choices',
  handOverTonight: 'hand-over-tonight',
  changeNightItem: 'change-night-item',
  cancelNightItem: 'cancel-night-item',
  sendBackPullRequest: 'send-back-pull-request',
  getMorningSummary: 'get-morning-summary',
};

export function registerUnattended(ipcMain: Pick<IpcMainLike, 'handle'>, handlers: UnattendedHandlers, log: { error(...args: unknown[]): void }): void {
  const names = Object.keys(CHANNELS).filter((name): name is keyof UnattendedHandlers => Object.hasOwn(handlers, name));
  for (const name of names) {
    ipcMain.handle(CHANNELS[name], async (_event: unknown, ...args: unknown[]) => {
      try {
        return await handlers[name](...args);
      } catch (err) {
        log.error(`[unattended] ${CHANNELS[name]} failed`, err);
        return { error: messageOf(err) };
      }
    });
  }
}

/** A change of a queued item, of a window's values. */
export function nightChangeOf(value: unknown): { profileId?: string; startAt?: number; until?: number } {
  const { profileId, startAt, until } = fieldsOf(value);
  return {
    ...(typeof profileId === 'string' && { profileId }),
    ...(typeof startAt === 'number' && Number.isInteger(startAt) && { startAt }),
    ...(typeof until === 'number' && Number.isInteger(until) && { until }),
  };
}
