// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell itself can do, as its commands: the focus, the tabs, the zoom, the way back, the quit, the prefix, the
// keys, and from a session's chat to its terminal and back.
import { useContext, useState } from 'react';
import { titleOf, type CommandId } from './commands';
import { UnsavedContext, useShell } from './hooks';
import { useHost } from './host';
import type { LiveSessions } from './live-sessions';
import type { Command } from './palette-model';
import { PreferencesContext } from './preferences';
import { quitStoppingSessions } from './quit-stop';
import { lostText, quitText } from './quit-text';
import { askPrefix } from './shortcuts-dialog';
import { sessionsOf } from './sidebar-model';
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
  /** What the shell has read of the sessions: which of them is a plain terminal. */
  readonly data: LiveSessions;
  readonly quit: () => void;
  readonly openPalette: () => void;
  /** Opens the list of the keys that work now (key-list.ts). */
  readonly listKeys: () => void;
  readonly reload: () => void;
  readonly update: Update | null;
}

const command = (id: CommandId, run: () => void): Command => ({ id, label: titleOf(id), group: 'Shell', run });

function useAsks({ quit }: ShellActionParts): { confirmQuit: () => void; stopAll: Command[]; changePrefix: () => void } {
  const { dialogs, link } = useShell();
  const unsaved = useContext(UnsavedContext);
  const preferences = useContext(PreferencesContext);
  const { outerKey } = useHost();
  const confirmQuit = async (): Promise<void> => {
    const stops = await quitText(link);
    const yes = await dialogs.confirm({ title: 'Quit Axiboard Server', text: `${stops}${lostText(unsavedOf(unsaved))}`, yes: 'Quit', danger: true });
    if (yes) quit();
  };
  const quitStopping = (): Promise<void> => quitStoppingSessions({ link, dialogs, lost: unsavedOf(unsaved), quit, plain: confirmQuit });
  // A second window takes nothing with it: the sessions are the first one's.
  const stopAll = link.second ? [] : [command('quit-stop-all', () => void quitStopping())];
  return { confirmQuit: () => void confirmQuit(), stopAll, changePrefix: () => void askPrefix(dialogs, preferences, outerKey) };
}

const updateCommands = (update: Update | null): Command[] => (update ? [{ id: 'update', label: update.label, group: 'Shell', run: update.show }] : []);

/** "Switch Chat and Terminal" of the session in front, from either of the two and from any other view of it. A plain terminal has no chat, as on the desktop. */
function switchCommands({ target, place, go }: Places, data: LiveSessions): Command[] {
  const session = sessionsOf(data).find((one) => one.sessionId === target.sessionId);
  if (!session || session.type === 'terminal') return [];
  return [command('chat-terminal', () => go(place.viewId === 'sessions.chat' ? 'terminal.live' : 'sessions.chat'))];
}

export function useShellActions(parts: ShellActionParts): ShellState {
  const { places, openPalette, listKeys, reload, update } = parts;
  const [area, setArea] = useState<Area>('sidebar');
  const [zoomed, setZoomed] = useState(false);
  const { confirmQuit, stopAll, changePrefix } = useAsks(parts);
  const { navigation } = useShell();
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
    command('shortcuts', () => navigation.open('shortcuts.settings', {})),
    command('view-keys', listKeys),
    command('quit', confirmQuit),
    ...switchCommands(places, parts.data),
    ...stopAll,
  ];
  // A zoomed view has no side bar beside it: giving the side bar the keyboard ends the zoom.
  const goTo = (next: Area): void => {
    if (next === 'sidebar') setZoomed(false);
    setArea(next);
  };
  return { area, setArea: goTo, zoomed, quit: confirmQuit, commands };
}
