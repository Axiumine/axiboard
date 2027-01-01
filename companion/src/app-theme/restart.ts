// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { reloadAppAsync } from 'expo';
import { StatusBar } from 'expo-status-bar';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { useDownload } from '@/files/download';
import { usePullDraft } from '@/pulls/queries';
import { useDrafts } from '@/sessions/drafts';
import { appliedLook } from './active';
import { statusBarStyleOfTheme } from './chrome';
import { atStart, followStep, mayRestart, type Activity } from './follow';
import { useReloadHolds } from './holds';
import { lookKey, type Look } from './look';
import { readSaved, writeSaved, type SavedTheme } from './saved';
import { isTyping } from './typing';

// The app takes its colours as it starts, so a new theme shows after a restart
// of its JavaScript (reloadAppAsync): by itself once that loses nothing, or when
// the notice's button asks for it.

/** How long the computer's theme must rest, and between two looks at whether a restart loses nothing. */
export const SETTLE_MS = 1500;

/**
 * A look the app does not show yet. `auto`: it restarts for it by itself once it
 * may. `said`: the notice shows (a restart had to wait, or only the user can ask).
 */
export type Waiting = { look: Look; auto: boolean; said: boolean };

export const useThemeChange = create<{ waiting: Waiting | null }>(() => ({ waiting: null }));

// Where the app is, told by ThemeSync.
let place: { routes: readonly string[]; path: string } = { routes: [], path: '' };
export function setPlace(routes: readonly string[], path: string) {
  place = { routes, path };
}

export function activityNow(): Activity {
  const drafts = Object.values(useDrafts.getState().bySession).some((draft) => !!draft.text.trim() || draft.attachments.length > 0 || !!draft.doubt) || Object.values(usePullDraft.getState().drafts).some((text) => !!text.trim());
  return {
    routes: place.routes,
    active: AppState.currentState === 'active',
    typing: isTyping(),
    holds: useReloadHolds.getState().count,
    drafts,
    transferring: !!useDownload.getState().current,
  };
}

/** The computer's look, or the default one, is `wanted`: keep it for the next start, and see about showing it. */
export function follow(wanted: Look) {
  const step = followStep(wanted, appliedLook, readSaved());
  // A look that cannot be kept would be gone after the restart.
  if (step.save && !writeSaved(step.save)) {
    useThemeChange.setState({ waiting: null });
    return;
  }
  useThemeChange.setState({
    waiting: step.action === 'none' ? null : { look: wanted, auto: step.action === 'restart', said: step.action === 'ask' },
  });
}

let restarting = false;

/** Restart the app to show `look`; false when it cannot be kept for the next start. */
export function restartInto(look: Look): boolean {
  if (restarting) return true;
  const { returnTo: _, ...saved } = readSaved();
  const next: SavedTheme = { ...saved, theme: look.theme, restartedFor: lookKey(look) };
  // A tab is opened again; a screen over the tabs closes with the restart.
  if (atStart(place.routes) && place.routes[0] === '(tabs)') next.returnTo = place.path;
  if (!writeSaved(next)) return false;
  restarting = true;
  // Android keeps the status bar's icons over the restart, and did not take what the new run asked:
  // they are set to the new theme's while this run still can.
  StatusBar.setStyle(statusBarStyleOfTheme(look.theme));
  reloadAppAsync('The app theme changed').catch(() => {
    restarting = false;
    StatusBar.setStyle(statusBarStyleOfTheme(appliedLook.theme));
  });
  return true;
}

/** Restart for the waiting look if that loses nothing now; otherwise say that it waits. */
export function tryRestart() {
  const { waiting } = useThemeChange.getState();
  if (!waiting?.auto) return;
  const activity = activityNow();
  if (!activity.active) return;
  if (mayRestart(activity) && restartInto(waiting.look)) return;
  if (!waiting.said) useThemeChange.setState({ waiting: { ...waiting, said: true } });
}

/** The tab to open after a restart, once. */
export function takeReturnTo(): string | null {
  const { returnTo, ...saved } = readSaved();
  if (!returnTo) return null;
  writeSaved(saved);
  return returnTo;
}
