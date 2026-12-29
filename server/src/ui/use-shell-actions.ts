// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the prefix and the palette do to the shell: the focus, the zoom, the quit, the prefix itself.
import { useContext, useState } from 'react';
import { UnsavedContext, useShell } from './hooks';
import { keyLabel } from './key-store';
import type { Command } from './palette-model';
import type { ShellActions } from './prefix';
import { unsavedOf } from './unsaved';
import type { Places } from './use-places';

export type Area = 'sidebar' | 'main';

export interface ShellState {
  readonly area: Area;
  readonly setArea: (area: Area) => void;
  readonly zoomed: boolean;
  readonly actions: ShellActions;
  /** The shell's own rows of the palette. */
  readonly commands: readonly Command[];
}

export interface ShellActionParts {
  readonly places: Places;
  readonly prefixKey: string;
  readonly savePrefix: (key: string) => void;
  readonly quit: () => void;
  readonly openPalette: () => void;
  readonly reload: () => void;
}

/** A prefix is a key held with ctrl or alt, so that it is no text. */
export const isPrefix = (key: string): boolean => /^(ctrl|alt)\+\S$/.test(key);

function useAsks({ prefixKey, savePrefix, quit }: ShellActionParts): { confirmQuit: () => void; changePrefix: () => void } {
  const { dialogs } = useShell();
  const unsaved = useContext(UnsavedContext);
  const confirmQuit = async (): Promise<void> => {
    const lost = unsavedOf(unsaved);
    const named = lost.length ? ` Not saved, and lost: ${lost.join(', ')}.` : '';
    const yes = await dialogs.confirm({ title: 'Quit Axiboard Server', text: `Sessions go on running. Schedules, notifications and phone access stop.${named}`, yes: 'Quit', danger: lost.length > 0 });
    if (yes) quit();
  };
  const changePrefix = async (): Promise<void> => {
    const key = (await dialogs.prompt({ title: 'Prefix key', label: 'ctrl or alt with one key, such as ctrl+] or ctrl+a', initial: prefixKey }))?.trim();
    if (!key) return;
    if (!isPrefix(key)) {
      dialogs.notice(`${key} cannot be the prefix`, 'error');
      return;
    }
    savePrefix(key);
    dialogs.notice(`The prefix is now ${keyLabel(key)}`);
  };
  return { confirmQuit: () => void confirmQuit(), changePrefix: () => void changePrefix() };
}

export function useShellActions(parts: ShellActionParts): ShellState {
  const { places, openPalette, reload } = parts;
  const [area, setArea] = useState<Area>('sidebar');
  const [zoomed, setZoomed] = useState(false);
  const { confirmQuit, changePrefix } = useAsks(parts);
  const actions: ShellActions = {
    palette: openPalette,
    focus: () => {
      setZoomed(false);
      setArea((was) => (was === 'main' ? 'sidebar' : 'main'));
    },
    tab: places.tab,
    tabAt: places.tabAt,
    zoom: () => {
      setZoomed((was) => !was);
      setArea('main');
    },
    back: places.back,
    quit: confirmQuit,
  };
  const command = (id: string, label: string, run: () => void): Command => ({ id: `shell:${id}`, label, group: 'Shell', run });
  const commands = [command('zoom', 'Zoom the view', actions.zoom), command('reload', 'Read projects and sessions again', reload), command('prefix', 'Change the prefix key', changePrefix), command('quit', 'Quit', confirmQuit)];
  return { area, setArea, zoomed, actions, commands };
}
