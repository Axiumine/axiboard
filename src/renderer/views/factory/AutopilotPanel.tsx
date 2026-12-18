// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Autopilot switch of the Factory tab: off by default, and turned on only after the user agreed to what it does.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactorySettings } from '../../../common/factory/types';
import { factoryApi } from './api';
import { showConsentDialog } from './ConsentDialog';
import { AUTOPILOT_POINTS } from './consent-text';
import { useFactoryRequest } from './use-request';

interface AutopilotProps {
  projectId: string;
  projectName: string;
  settings: FactorySettings;
}

/** On Windows and Linux the app has no background service: the autopilot works while Axiboard is open. */
const needsOpenApp = (): boolean => window.api.platform === 'win32' || window.api.platform === 'linux';

export function AutopilotPanel({ projectId, projectName, settings }: Readonly<AutopilotProps>): ReactElement {
  const [open, setOpen] = useState(false);
  const { error, run } = useFactoryRequest();

  const toggle = (on: boolean): void => {
    if (on && !settings.autopilotConsentAt) {
      showConsentDialog({ projectId, projectName, what: 'autopilot' });
      return;
    }
    void run(() => factoryApi().saveFactorySettings(projectId, { autopilot: on }));
  };

  return (
    <div className="fx-autopilot">
      <label className="fx-switch">
        <input type="checkbox" role="switch" checked={settings.autopilot} onChange={event => toggle(event.target.checked)} />
        <span className="fx-switch-track" aria-hidden="true"></span>
        <span className="fx-switch-label">Autopilot</span>
      </label>
      <span className="fx-autopilot-text">Starts marked items, new labeled issues and production errors by itself, within the quota and slot limits.</span>
      {needsOpenApp() ? <span className="fx-autopilot-text fx-autopilot-open">Works only while Axiboard is open.</span> : null}
      <button type="button" className="fx-link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>What it does...</button>
      {open ? <ul className="fx-points fx-autopilot-points">{AUTOPILOT_POINTS.map(point => <li key={point}>{point}</li>)}</ul> : null}
      {error === null ? null : <div className="fx-error" role="alert">{error}</div>}
    </div>
  );
}
