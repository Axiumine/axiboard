// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a skill brings beside its text, each closed until it is opened: its text is asked for only then.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentSkillFile } from '../../../../shared/src/agent-knowledge';
import { filesTitle, fileSize } from '../../../../shared/src/agents-knowledge-skills';
import { textIn } from '../../../common/unknown-values';

type ReadText = (path: string) => Promise<{ text: string } | { error: string }>;

async function textOf(read: ReadText, path: string): Promise<string> {
  try {
    const answer = await read(path);
    return 'error' in answer ? answer.error : answer.text;
  } catch (error) {
    return textIn(error);
  }
}

function SkillFile({ file, read }: Readonly<{ file: AgentSkillFile; read: ReadText }>): ReactElement {
  const [text, setText] = useState<string | null>(null);
  const open = (isOpen: boolean): void => {
    if (isOpen && text === null) void textOf(read, file.path).then(setText);
  };
  return (
    <details className="agp-package-file" onToggle={(event) => open(event.currentTarget.open)}>
      <summary className="agp-mono">
        {file.path} <span className="agp-dim">{fileSize(file.size)}</span>
      </summary>
      <pre className="agp-package-text">{text ?? 'Reading…'}</pre>
    </details>
  );
}

export function SkillFiles({ files, read }: Readonly<{ files: readonly AgentSkillFile[]; read: ReadText }>): ReactElement | null {
  if (!files.length) return null;
  return (
    <details className="agp-skill-files">
      <summary className="agp-dim">{filesTitle(files.length)}</summary>
      <div className="agp-package-files">
        {files.map((file) => (
          <SkillFile key={file.path} file={file} read={read} />
        ))}
      </div>
    </details>
  );
}
