// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project and the repository a case or a calibration runs in.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { TRIAL_WORDS } from '../../../../shared/src/agents-away-trials';
import { startProjects } from './agent-actions';

const NONE: string[] = [];

/** The folders of a project, read again when it changes; the first one is picked when none of them is. */
function useFolders(projectId: string, folder: string, onFolder: (folder: string) => void): string[] {
  const [read, setRead] = useState<{ projectId: string; folders: string[] }>({ projectId: '', folders: [] });
  useEffect(() => {
    let isCurrent = true;
    void (projectId ? window.api.getAgentTrialFolders(projectId) : Promise.resolve([])).then((answer) => {
      if (isCurrent) setRead({ projectId, folders: Array.isArray(answer) ? answer : [] });
    });
    return () => {
      isCurrent = false;
    };
  }, [projectId]);
  // The folders of the project picked before are not this one's: none until its own are read.
  const folders = read.projectId === projectId ? read.folders : NONE;
  const [first] = folders;
  useEffect(() => {
    if (first && !folders.includes(folder)) onFolder(first);
  }, [folders, first, folder, onFolder]);
  return folders;
}

interface Props {
  projectId: string;
  folder: string;
  onPick: (place: { projectId: string; folder: string }) => void;
  onFolder: (folder: string) => void;
}

export function TrialPlace({ projectId, folder, onPick, onFolder }: Readonly<Props>): ReactElement {
  const folders = useFolders(projectId, folder, onFolder);
  return (
    <div className="agp-form-row">
      <label className="agp-check">
        {TRIAL_WORDS.project}
        <select className="settings-select" value={projectId} onChange={(event) => onPick({ projectId: event.target.value, folder: '' })}>
          <option value="">{TRIAL_WORDS.pickProject}</option>
          {startProjects().map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label className="agp-check">
        {TRIAL_WORDS.repository}
        <select className="settings-select agp-context-project" value={folder} disabled={!folders.length} onChange={(event) => onFolder(event.target.value)}>
          {folders.map((one) => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
