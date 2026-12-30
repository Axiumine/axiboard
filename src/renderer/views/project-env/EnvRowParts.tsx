// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of a row of the Preload tab's sidebar (EnvTab.tsx Row).
import * as EnvFilesModel from '../../../../shared/src/env-files-model';
import type { Actions } from './env-actions';
import type { Entry } from './env-store';

/** The folder's button: its icon, its name, and its file or that it has none. */
export function OpenFolder({ entry, icon, where, actions }: Readonly<{ entry: Entry; icon: string; where: string; actions: Actions | undefined }>) {
  const fileName = EnvFilesModel.ENV_FILE_NAME;
  return (
    <button
      type="button"
      className="ws-env-open"
      data-path={entry.path}
      disabled={!entry.exists}
      title={entry.filePath || where}
      onClick={() => {
        void actions?.open(entry.path);
      }}
    >
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS dashboard or folder) */}
      <span className="ws-env-icon" dangerouslySetInnerHTML={{ __html: icon }}></span>
      <span className="ws-env-text">
        <span className="ws-env-label">{entry.label}</span>
        <span className="ws-env-file">{entry.exists ? fileName : `No ${fileName} yet`}</span>
      </span>
    </button>
  );
}

/** The + of a folder without a file. */
export function CreateFile({ entry, icon, where, actions }: Readonly<{ entry: Entry; icon: string; where: string; actions: Actions | undefined }>) {
  const fileName = EnvFilesModel.ENV_FILE_NAME;
  return (
    <button
      type="button"
      className="ws-env-create"
      data-path={entry.path}
      title={`Create ${fileName} in ${where}`}
      aria-label={`Create ${fileName} in ${entry.label}`}
      onClick={(e) => {
        void actions?.create(e.currentTarget, entry.path);
      }}
      // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS.plus)
      dangerouslySetInnerHTML={{ __html: icon }}
    ></button>
  );
}

/** The warning of a file that Git would commit, with the button that keeps it out. */
export function NotIgnored({ path, actions }: Readonly<{ path: string; actions: Actions | undefined }>) {
  const fileName = EnvFilesModel.ENV_FILE_NAME;
  return (
    <div className="ws-env-warn">
      Not ignored by Git: it could be committed.
      <button
        type="button"
        className="ws-env-exclude"
        data-path={path}
        title={`Add /${fileName} to this clone's .git/info/exclude, which is never committed`}
        onClick={(e) => {
          void actions?.exclude(e.currentTarget, path);
        }}
      >
        Ignore in this clone
      </button>
    </div>
  );
}
