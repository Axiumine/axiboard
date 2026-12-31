// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last step: a first project, with what New project asks for at the least: a name, the folders, and how to work in one
// that is a git repository. The rest is in New project (views/new-project).
import * as React from 'react';
import { present } from '../../../common/present';
import { FolderList } from '../new-project/NewProjectDialog';
import { NewProjectController } from '../new-project/new-project-controller';
import { StepPage } from './StepPage';
import type { StepState } from './StepPage';

/** The project as it is written so far; `close` runs once it is made. */
export function useFirstProject(close: () => void): NewProjectController {
  const [project] = React.useState(() => new NewProjectController({ isShort: true }));
  React.useSyncExternalStore(project.subscribe, project.getVersion);
  React.useEffect(() => {
    project.onClose = close;
  }, [project, close]);
  React.useEffect(() => {
    void project.open();
  }, [project]);
  return project;
}

export const projectState = ({ name, createDisabled }: NewProjectController): StepState => ({ line: name.trim() || 'Optional', isSet: name.trim() !== '' && !createDisabled });

export function ProjectStep({ project }: Readonly<{ project: NewProjectController }>): React.ReactElement {
  const name = React.useRef<HTMLInputElement>(null);
  React.useLayoutEffect(() => {
    present(name.current, 'name of the project').focus();
  }, []);
  return (
    <StepPage title="Your first project" text="A project keeps the sessions, the plan and the notes of one piece of work together, on the folders you choose.">
      <label className="new-project-label" htmlFor="first-project-name">
        Name
      </label>
      <div className="folder-input-row">
        <input
          ref={name}
          type="text"
          id="first-project-name"
          placeholder="Website redesign"
          autoComplete="off"
          spellCheck={false}
          defaultValue={project.name}
          onChange={(event) => {
            project.setName(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && projectState(project).isSet) void project.create();
          }}
        />
      </div>
      <div className="np-row-head">
        <span className="new-project-label">Works in</span>
        <button
          type="button"
          className="np-link"
          onClick={() => {
            void project.browse();
          }}
        >
          Add folder
        </button>
      </div>
      <FolderList c={project} ready={project.ready} />
      {project.error ? (
        <div className="settings-notice" role="alert">
          {project.error}
        </div>
      ) : null}
    </StepPage>
  );
}
