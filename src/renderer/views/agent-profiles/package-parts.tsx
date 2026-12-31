// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the export and import dialogs share: the files of an agent's folder, each closed until it is opened, and a list
// of lines under a title.
import type { ReactElement } from 'react';
import type { AgentPackageFile } from '../../../common/ipc/agents-package-api';

export function PackageFiles({ files }: Readonly<{ files: readonly AgentPackageFile[] }>): ReactElement {
  return (
    <div className="agp-package-files">
      {files.map((file) => (
        <details key={file.path} className="agp-package-file">
          <summary className="agp-mono">{file.path}</summary>
          <pre className="agp-package-text">{file.text}</pre>
        </details>
      ))}
    </div>
  );
}

export function PackageLines({ title, lines, isWarning = false }: Readonly<{ title: string; lines: readonly string[]; isWarning?: boolean }>): ReactElement | null {
  if (!lines.length) return null;
  return (
    <div className="agp-package-lines" role="note">
      <span className="ws-card-strong">{title}</span>
      {lines.map((line) => (
        <span key={line} className={isWarning ? 'agp-tag-warn' : 'agp-dim'}>
          {line}
        </span>
      ))}
    </div>
  );
}
