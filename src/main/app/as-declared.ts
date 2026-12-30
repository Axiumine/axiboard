// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts hands the parts of the app, under the types those parts declare (main-types.d.ts). Where a module's own type
// says it more loosely, its overload here says so, once and for that module alone.

import type { AlertValues, ElectronMain, LauncherModule, RegistryModule, ScheduleReaders, StatesModule, TunnelsModule, WebPagesSetup } from '../main-types';

type Projects = typeof import('../projects');
type SessionCache = typeof import('../session-cache');

export function asDeclared(part: typeof import('electron')): ElectronMain;
export function asDeclared(part: typeof import('../session-states').sessionStates): StatesModule['sessionStates'];
export function asDeclared(part: typeof import('../remote-launch').createSessionLauncher): LauncherModule['createSessionLauncher'];
export function asDeclared(part: typeof import('../remote-tunnels').createRemoteTunnels): TunnelsModule['createRemoteTunnels'];
export function asDeclared(part: typeof import('../ipc-registry').getHandler): RegistryModule['getHandler'];
export function asDeclared(part: typeof import('../../../shared/src/settings-model')): AlertValues & typeof import('../../../shared/src/settings-model');
export function asDeclared(part: SessionCache): SessionCache & Pick<Parameters<Projects['init']>[0], 'buildProjectsFromCache'>;
export function asDeclared(part: Projects): ScheduleReaders & Projects;
export function asDeclared(part: typeof import('../web-page')): WebPagesSetup & typeof import('../web-page');
/** The part itself: only its type is another. */
export function asDeclared(part: object): object {
  return part;
}
