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
  /** Claude Code's user settings files, one for each account, the default one's first (claude-accounts.ts). */
  settingsFiles(): string[];
  /** Where the answers are saved: it moves with the projects folder. */
  answersFile(): string;
  execPath: string;
  script: string;
  /** An installed app: only it moves a hook already there to itself. */
  isPackaged: boolean;
}

export function register(ipcMain: IpcMainLike, ctx: ClaudeHooksDeps): { accountsChanged(): void } {
  const command = () => sideAnswersCommand({ execPath: ctx.execPath, script: ctx.script, answersFile: ctx.answersFile() });
  const told = ({ on, error }: HookState) => ({ on, file: ctx.answersFile(), ...(error ? { error } : {}) });
  // The hook names the app's program and the projects folder, which an update or a setting can move.
  const current = (): HookState => {
    const [first = { on: false }] = ctx.settingsFiles().map((file) => {
      const state = sideAnswersHook(file);
      return ctx.isPackaged && state.on && state.command !== command() ? setSideAnswersHook(file, command()) : state;
    });
    return first;
  };
  /** In every account's settings, or out of them all; the first error is told. */
  const setAll = (on: boolean): HookState => {
    const states = ctx.settingsFiles().map(file => setSideAnswersHook(file, on ? command() : null));
    return { ...(states[0] || { on: false }), ...(states.find(state => state.error) || {}) };
  };
  try { current(); } catch {}
  ipcMain.handle('get-side-answers', () => told(current()));
  ipcMain.handle('set-side-answers', (_event: unknown, on: unknown) => told(setAll(on === true)));
  return {
    /**
     * An account that is new gets the hook too, when the user turned it on:
     * the same one, and the hooks already there stay as they are. Only an
     * installed app does it, as it does with a hook it moves.
     */
    accountsChanged() {
      if (!ctx.isPackaged) return;
      try {
        const { on, command: there } = current();
        if (!on || !there) return;
        for (const file of ctx.settingsFiles()) if (!sideAnswersHook(file).on) setSideAnswersHook(file, there);
      } catch {}
    },
  };
}
