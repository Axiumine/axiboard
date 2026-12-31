// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a question would send, before it is sent: the CLI and the account, the company that gets it, how much text,
// and the text itself.
import type { ReactElement } from 'react';
import type { AgentCli } from '../../../../shared/src/agent-profile';
import { askedWithText, sentSizeText } from '../../../../shared/src/agents-learn-words';
import type { AgentLearnPreview } from '../../../common/ipc/agents-learn-api';
import { CLI_NAMES } from './agent-look';

export function LearnPreview({ preview, onCli }: Readonly<{ preview: AgentLearnPreview; onCli: (cli: AgentCli) => void }>): ReactElement {
  const { cli, clis, text } = preview;
  return (
    <div className="agp-learn-preview">
      <label className="agp-learn-field">
        <span>Asked to</span>
        <select
          className="settings-select"
          value={cli}
          onChange={(event) => {
            const picked = clis.find((one) => one === event.target.value);
            if (picked) onCli(picked);
          }}
        >
          {clis.map((one) => (
            <option key={one} value={one}>
              {CLI_NAMES[one]}
            </option>
          ))}
        </select>
      </label>
      <p>{askedWithText(preview)}</p>
      <p>{sentSizeText(preview)}</p>
      <details>
        <summary>Show the text that is sent</summary>
        <pre className="agp-learn-text">{text}</pre>
      </details>
    </div>
  );
}
