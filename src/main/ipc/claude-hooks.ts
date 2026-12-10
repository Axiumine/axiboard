// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IPC handlers of Settings › Claude Code: the hook that saves side
// questions' answers (claude-hook-settings.ts). They change the user's Claude
// settings, so only the app's windows have them, never a phone.

import { setSideAnswersHook, sideAnswersCommand, sideAnswersHook } from '../claude-hook-settings';
import type { HookState } from '../claude-hook-settings';

interface IpcMainLike {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
}

export interface ClaudeHooksDeps {
  /** Claude Code's user settings file. */
  settingsFile: string;
  /** Where the answers are saved: it moves with the projects folder. */
  answersFile(): string;
  execPath: string;
  script: string;
  /** An installed app: only it moves a hook already there to itself. */
  isPackaged: boolean;
}

export function register(ipcMain: IpcMainLike, ctx: ClaudeHooksDeps): void {
  const command = () => sideAnswersCommand({ execPath: ctx.execPath, script: ctx.script, answersFile: ctx.answersFile() });
  const told = ({ on, error }: HookState) => ({ on, file: ctx.answersFile(), ...(error ? { error } : {}) });
  // The hook names the app's program and the projects folder, which an update or a setting can move.
  const current = (): HookState => {
    const state = sideAnswersHook(ctx.settingsFile);
    return ctx.isPackaged && state.on && state.command !== command() ? setSideAnswersHook(ctx.settingsFile, command()) : state;
  };
  try { current(); } catch {}
  ipcMain.handle('get-side-answers', () => told(current()));
  ipcMain.handle('set-side-answers', (_event: unknown, on: unknown) => told(setSideAnswersHook(ctx.settingsFile, on === true ? command() : null)));
}
