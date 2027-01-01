// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands offered now, by the shell and by each view, and the menus a right click opens. A view offers what it can
// do for as long as it is there:
//
//   useCommands([{ id: 'new-track', label: 'New track…', group: 'Project', run }]);
//
// The palette lists them all. One whose id is in commands.ts also runs on its key after the prefix, from inside a
// session's terminal too. The run called is the latest one given.
import { createContext, useContext, useEffect, useRef } from 'react';
import type { ViewTarget } from './contract';
import type { Command } from './palette-model';
import { createStore, useStore, type Store } from './store';

export type MenuOpener = (target: ViewTarget) => void;

export interface CommandRegistry {
  readonly offered: Store<readonly (readonly Command[])[]>;
  /** Answers how to take them back. */
  readonly offer: (commands: readonly Command[]) => () => void;
  readonly offerMenu: (open: MenuOpener) => () => void;
  /** Asks who offered a menu for what a row names; each opens its own, or none. */
  readonly openMenu: MenuOpener;
}

export function createCommandRegistry(): CommandRegistry {
  const offered = createStore<readonly (readonly Command[])[]>([]);
  const menus = new Set<MenuOpener>();
  return {
    offered,
    offer: (commands) => {
      offered.set((was) => [...was, commands]);
      return () => offered.set((was) => was.filter((one) => one !== commands));
    },
    offerMenu: (open) => {
      menus.add(open);
      return () => {
        menus.delete(open);
      };
    },
    openMenu: (target) => {
      for (const open of menus) open(target);
    },
  };
}

export const CommandsContext = createContext<CommandRegistry>(createCommandRegistry());

/** The commands as they are kept: the run of each is the latest one given. */
function standIns(latest: { readonly current: readonly Command[] }): Command[] {
  const run = (id: string): void => latest.current.find((one) => one.id === id)?.run();
  return latest.current.map((command) => ({ ...command, run: () => run(command.id) }));
}

export function useCommands(commands: readonly Command[]): void {
  const registry = useContext(CommandsContext);
  const latest = useRef(commands);
  latest.current = commands;
  const named = commands.map(({ id, label, group }) => `${id}\n${label}\n${group}`).join('\n');
  useEffect(() => registry.offer(standIns(latest)), [registry, named]);
}

/** Every command offered now: what was offered by a part inside another comes first. */
export const useOfferedCommands = (): Command[] => useStore(useContext(CommandsContext).offered).flat();

/** Opens the menu of what a right click names, for a thing that is not on screen itself, as a row of the side bar. */
export function useContextMenu(open: MenuOpener): void {
  const registry = useContext(CommandsContext);
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => registry.offerMenu((target) => latest.current(target)), [registry]);
}

export const useOpenMenu = (): MenuOpener => useContext(CommandsContext).openMenu;
