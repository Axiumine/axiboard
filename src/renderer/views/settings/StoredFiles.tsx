// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a model is made of, in Settings › Voice: how much each takes, where
// it is, and a button that shows it in the file manager of the system.
import * as React from 'react';
import { sizeText } from '../../../common/size-text';
import type { StoredFile } from '../../../common/stored-file';
import { ICONS } from '../../ui/icons';
import { SvgIcon } from '../worktrees/SvgIcon';

const SHOW: Readonly<Record<string, string>> = { darwin: 'Show in Finder', win32: 'Show in Explorer' };

export function StoredFiles({ files }: Readonly<{ files: readonly StoredFile[] }>): React.ReactElement | null {
  const [problem, setProblem] = React.useState<string | null>(null);
  if (files.length === 0) return null;
  const label = SHOW[window.api.platform] ?? 'Show in folder';
  const show = (path: string): void => {
    void window.api.revealFile(path).then((done) => {
      setProblem(done?.error ?? null);
    });
  };
  return (
    <>
      <ul className="voice-files" aria-label="On this disk">
        {files.map(({ path, bytes }) => (
          <li key={path}>
            <button
              type="button"
              className="voice-file-show"
              title={label}
              aria-label={`${label}: ${path}`}
              onClick={() => {
                show(path);
              }}
            >
              <SvgIcon html={ICONS.folderOpen(14)} />
            </button>
            <span className="voice-file-size">{sizeText(bytes)}</span>
            <span className="voice-file-path">{path}</span>
          </li>
        ))}
      </ul>
      {problem ? (
        <div className="settings-notice" role="alert">
          {problem}
        </div>
      ) : null}
    </>
  );
}
