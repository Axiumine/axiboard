// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's Factory card: how many jobs need the user and how many pull requests are ready. A click opens the
// Factory tab. Nothing is drawn while the factory is off for the project.
import type { ReactElement } from 'react';
import { useFactoryProject } from '../factory/marks';
import { needsYou, prReady } from '../../../../shared/src/factory-board-model';
import { own as shell } from './shell-calls';
import type { ShellProject } from './shell-state';

export function FactoryCard({ project }: Readonly<{ project: ShellProject }>): ReactElement | null {
  const factory = useFactoryProject(project.id);
  if (!factory?.enabled) return null;
  const text = `Factory: ${needsYou(factory.jobs).length} need you, ${prReady(factory.jobs).length} ready`;
  return (
    <div className="ws-card ws-factory-card">
      <div className="ws-card-row">
        <button type="button" className="ws-ghost ws-factory-open" id="ws-factory-open" title="The Factory tab: the jobs and what needs you" onClick={() => shell.showProjectTab(project, 'factory')}>{text}</button>
      </div>
    </div>
  );
}
