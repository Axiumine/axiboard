// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/prompt-improver/PromptImproverMain.tsx and the harness of its golden test, which used to live
// there (testing/page-names/README.md): the improver in the main window as one component that publishes its functions on
// window, and the harness that loads a legacy page and renders it.
import * as React from 'react';
import { PromptImproverOverlay, improverMain, setupPromptImproverMain } from '../../../../src/renderer/views/prompt-improver/PromptImproverMain';
import type { PromptImproverController } from '../../../../src/renderer/views/prompt-improver/controller';
import { CommandsMain } from '../commands/CommandPalette';
import { pageWindow } from '../../publish';

/** The improver in the main window, as one component (the golden tests): it publishes its functions on window. */
export function PromptImproverMain(): React.ReactElement | null {
  const [controller, setController] = React.useState<PromptImproverController | null>(null);
  React.useEffect(() => {
    const win = pageWindow();
    const made = setupPromptImproverMain();
    const names = Object.keys(improverMain() ?? {});
    Object.assign(win, improverMain());
    setController(made.controller);
    return () => {
      made.dispose();
      for (const name of names) Reflect.deleteProperty(win, name);
    };
  }, []);
  return controller ? <PromptImproverOverlay controller={controller} /> : null;
}

type Golden<V> = {
  loadLegacy: (opts: Record<string, unknown>) => Promise<object>;
  renderReact: (element: React.ReactElement, opts: Record<string, unknown>) => Promise<V>;
};

/** The harness of the golden tests: index.html's helpers, then PromptImproverMain. */
export async function renderPromptImproverMain<V>(golden: Golden<V>, opts: Record<string, unknown>): Promise<V> {
  const env = await golden.loadLegacy(opts);
  // The Commands palette gives the improver the session in front (commandCatalogTarget…).
  return golden.renderReact(
    <>
      <CommandsMain />
      <PromptImproverMain />
    </>,
    { env, lexical: true },
  );
}
