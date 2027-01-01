// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell itself can do, as its commands: the focus, the tabs, the zoom, the way back, the quit, the prefix and
// the keys.
import { useContext, useState } from 'react';
import { sameAs, titleOf, type CommandId } from './commands';
import { UnsavedContext, useShell } from './hooks';
import { keyLabel } from './key-store';
import type { Command } from './palette-model';
import { PreferencesContext, usePreference } from './preferences';
import { asPrefix, PREFIX } from './prefix';
import { quitStoppingSessions } from './quit-stop';
import { lostText, quitText } from './quit-text';
import { showShortcuts } from './shortcuts-dialog';
import { unsavedOf } from './unsaved';
import type { Update } from './update';
import type { Places } from './use-places';

export type Area = 'sidebar' | 'main';

export interface ShellState {
  readonly area: Area;
  readonly setArea: (area: Area) => void;
  readonly zoomed: boolean;
  readonly quit: () => void;
  readonly commands: readonly Command[];
}

export interface ShellActionParts {
  readonly places: Places;
  readonly quit: () => void;
  readonly openPalette: () => void;
  /** Opens the list of the keys that work now (key-list.ts). */
  readonly listKeys: () => void;
  readonly reload: () => void;
  readonly update: Update | null;
}

const command = (id: CommandId, run: () => void): Command => ({ id, label: titleOf(id), group: 'Shell', run });

function useAsks({ quit }: ShellActionParts): { confirmQuit: () => void; stopAll: Command[]; changePrefix: () => void; keys: () => void } {
  const { dialogs, link } = useShell();
  const unsaved = useContext(UnsavedContext);
  const preferences = useContext(PreferencesContext);
  const [prefixKey, savePrefix] = usePreference(PREFIX);
  const confirmQuit = async (): Promise<void> => {
    const stops = await quitText(link);
    const yes = await dialogs.confirm({ title: 'Quit Axiboard Server', text: `${stops}${lostText(unsavedOf(unsaved))}`, yes: 'Quit', danger: true });
    if (yes) quit();
  };
  const changePrefix = async (): Promise<void> => {
    const typed = (await dialogs.prompt({ title: 'Prefix key', label: 'ctrl or alt with one key, such as ctrl+] or ctrl+a', initial: prefixKey }))?.trim();
    if (!typed) return;
    const key = asPrefix(typed);
    if (key === null) {
      dialogs.notice(sameAs(typed.toLowerCase()) ?? `${typed} cannot be the prefix`, 'error');
      return;
    }
    savePrefix(key);
    dialogs.notice(`The prefix is now ${keyLabel(key)}`);
  };
  const quitStopping = (): Promise<void> => quitStoppingSessions({ link, dialogs, lost: unsavedOf(unsaved), quit, plain: confirmQuit });
  // A second window takes nothing with it: the sessions are the first one's.
  const stopAll = link.second ? [] : [command('quit-stop-all', () => void quitStopping())];
  return { confirmQuit: () => void confirmQuit(), stopAll, changePrefix: () => void changePrefix(), keys: () => void showShortcuts(dialogs, preferences, prefixKey) };
}

const updateCommands = (update: Update | null): Command[] => (update ? [{ id: 'update', label: update.label, group: 'Shell', run: update.show }] : []);

export function useShellActions(parts: ShellActionParts): ShellState {
  const { places, openPalette, listKeys, reload, update } = parts;
  const [area, setArea] = useState<Area>('sidebar');
  const [zoomed, setZoomed] = useState(false);
  const { confirmQuit, stopAll, changePrefix, keys } = useAsks(parts);
  const focus = (): void => {
    setZoomed(false);
    setArea((was) => (was === 'main' ? 'sidebar' : 'main'));
  };
  const zoom = (): void => {
    setZoomed((was) => !was);
    setArea('main');
  };
  const commands = [
    ...updateCommands(update),
    command('command-palette', openPalette),
    command('focus', focus),
    command('next-tab', () => places.tab(1)),
    command('previous-tab', () => places.tab(-1)),
    command('zoom', zoom),
    command('back', places.back),
    command('reload', reload),
    command('prefix', changePrefix),
    command('shortcuts', keys),
    command('view-keys', listKeys),
    command('quit', confirmQuit),
    ...stopAll,
  ];
  // A zoomed view has no side bar beside it: giving the side bar the keyboard ends the zoom.
  const goTo = (next: Area): void => {
    if (next === 'sidebar') setZoomed(false);
    setArea(next);
  };
  return { area, setArea: goTo, zoomed, quit: confirmQuit, commands };
}
