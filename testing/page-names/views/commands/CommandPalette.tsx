// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/commands/CommandPalette.tsx and the harnesses of its golden tests, which used to live
// there (testing/page-names/README.md): the palette in the main window as one component that publishes its functions
// on window (and `commandPalette`, the open palette, which grid-view.js and session-overview.js read by name), and the
// harnesses that load a legacy page and render it.
import * as React from 'react';
import { CommandPaletteHooked, CommandsWindow, commandsMain, setupCommandsMain } from '../../../../src/renderer/views/commands/CommandPalette';
import type { CommandPaletteController } from '../../../../src/renderer/views/commands/controller';
import { pageWindow } from '../../publish';

/** `commandPalette` as the legacy global: the open palette (its `anchor` is what grid cards compare), or null. */
export function publishPalette(controller: CommandPaletteController, target: object = window): void {
  Object.defineProperty(target, 'commandPalette', { get: () => controller.palette, configurable: true });
}

/** The palette in the main window, as one component (the golden tests): it publishes the functions on window, and `commandPalette`. */
export function CommandsMain(): React.ReactElement | null {
  const [controller, setController] = React.useState<CommandPaletteController | null>(null);
  React.useEffect(() => {
    const win = pageWindow();
    const made = setupCommandsMain();
    const fns = commandsMain() ?? {};
    const names = Object.keys(fns);
    Object.assign(win, fns);
    publishPalette(made.controller);
    setController(made.controller);
    return () => {
      made.dispose();
      for (const name of names) Reflect.deleteProperty(win, name);
      delete win.commandPalette;
    };
  }, []);
  return controller ? <CommandPaletteHooked controller={controller} /> : null;
}

type Golden<V> = {
  loadLegacy: (opts: object) => Promise<{ window: Record<string, unknown> }>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
};

/** The harness of the golden tests: commands.html's helpers, then CommandsWindow. */
export async function renderCommandsWindow<V>(golden: Golden<V>, opts: object): Promise<V> {
  const env = await golden.loadLegacy({ ...opts, page: 'commands', scripts: ['action-icons.js', 'icons.js', 'session-config.js', 'utils.js', 'tool-window.js'] });
  return golden.renderReact(<CommandsWindow />, { env, lexical: true });
}

/** The harness of the golden tests: index.html's helpers, then CommandsMain. */
export async function renderCommandsMain<V>(golden: Golden<V>, opts: object): Promise<V> {
  const env = await golden.loadLegacy(opts);
  return golden.renderReact(<CommandsMain />, { env, lexical: true });
}
