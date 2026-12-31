// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Repository Settings drawer's content (D2b): the header and tabs, then the
// panel of the open tab (the Repository Settings, the Global Preferences, or a
// note when no repository is selected).
// Drawn by settings.ts's gitGraphRenderSettingsDrawer as the live React root of
// the drawer.
import { GlobalPreferences, RepositorySettings, SettingsHeader } from './SettingsPanels';
import type { RepositorySettingsProps, SettingsCalls } from './SettingsPanels';
import type { GlobalPrefsView } from '../types';

export type DrawerPanel = { kind: 'repository'; props: RepositorySettingsProps } | { kind: 'global'; prefs: GlobalPrefsView; advancedJson: string } | { kind: 'none' };

export interface SettingsDrawerProps {
  /** The drawer's element, where the Advanced textarea's parse error is kept. */
  host?: Element;
  title: string;
  tab: string;
  panel: DrawerPanel;
  calls: SettingsCalls;
}

/** The panel of the open tab. */
function panelBody(panel: DrawerPanel, host: Element | undefined, calls: SettingsCalls) {
  if (panel.kind === 'global') return <GlobalPreferences prefs={panel.prefs} advancedJson={panel.advancedJson} host={host} calls={calls} />;
  return panel.kind === 'repository' ? <RepositorySettings {...panel.props} calls={calls} /> : <div className="gg-empty-row">No repository selected.</div>;
}

export function SettingsDrawerContent({ host, title, tab, panel, calls }: Readonly<SettingsDrawerProps>) {
  return (
    <>
      <SettingsHeader title={title} tab={tab} calls={calls} />
      {panelBody(panel, host, calls)}
    </>
  );
}
