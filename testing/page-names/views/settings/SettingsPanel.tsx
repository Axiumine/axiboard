// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The island of views/settings/SettingsPanel.tsx as one component that publishes the functions on window, and the harness
// of the golden tests, which used to live there (testing/page-names/README.md).
import * as React from 'react';
import { LicensesDialog } from '../../../../src/renderer/views/settings/LicensesDialog';
import { setupSettings, settingsMain } from '../../../../src/renderer/views/settings/SettingsPanel';
import type { SettingsController } from '../../../../src/renderer/views/settings/SettingsPanel';
import { pageWindow } from '../../publish';

/** The island as one component (the golden tests): it publishes the functions on window. */
export function SettingsIsland(): React.ReactElement | null {
  const [controller, setController] = React.useState<SettingsController | null>(null);
  React.useEffect(() => {
    const win = pageWindow();
    const made = setupSettings();
    const fns = settingsMain() ?? {};
    const names = Object.keys(fns);
    Object.assign(win, fns);
    setController(made);
    return () => {
      made.dispose();
      for (const name of names) Reflect.deleteProperty(win, name);
    };
  }, []);
  return controller ? <LicensesDialog store={controller.licenses} /> : null;
}

type Golden<V> = {
  loadLegacy: (opts: object) => Promise<{ document: Document }>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
};

/** The harness of the golden tests: index.html's helpers, then the island. */
export async function renderSettings<V>(golden: Golden<V>, opts: object): Promise<V> {
  const env = await golden.loadLegacy(opts);
  return golden.renderReact(<SettingsIsland />, { env });
}
