// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the dialog of a squad says of the sessions that would start with nothing to stop them: each starts with the
// settings of the folder where the sessions of the track chosen start, so it is a line for each CLI of the squad.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { BypassNote } from '../unattended/BypassNote';
import { useFolderOptions } from '../unattended/folder-options';

interface SquadModesProps {
  projectId: string;
  /** '' for the project's own sessions. */
  trackId: string;
  clis: readonly string[];
}

async function folderOf(projectId: string, trackId: string): Promise<string> {
  try {
    const context = await window.api.getScheduleContext({ projectId, trackId: trackId || null });
    return context.error ? '' : context.target.projectPath;
  } catch {
    // A folder that cannot be told leaves the dialog without the lines: the start says what is wrong.
    return '';
  }
}

function FolderModes({ folder, clis }: Readonly<{ folder: string; clis: readonly string[] }>): ReactElement {
  const options = useFolderOptions(folder);
  return (
    <>
      {[...new Set(clis)].map((cli) => (
        <BypassNote key={cli} cli={cli} agent={undefined} options={options} />
      ))}
    </>
  );
}

export function SquadModes({ projectId, trackId, clis }: Readonly<SquadModesProps>): ReactElement | null {
  const [folder, setFolder] = useState('');
  useEffect(() => {
    let isOpen = true;
    void folderOf(projectId, trackId).then((found) => {
      if (isOpen) setFolder(found);
    });
    return () => {
      isOpen = false;
    };
  }, [projectId, trackId]);
  return folder ? <FolderModes folder={folder} clis={clis} /> : null;
}
