// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a question would send, before it is sent: the CLI and the account, the company that gets it, how much text,
// and the text itself.
import type { ReactElement } from 'react';
import type { AgentCli } from '../../../../shared/src/agent-profile';
import type { AgentLearnPreview } from '../../../common/ipc/agents-learn-api';
import { CLI_NAMES } from './agent-look';

const count = (value: number): string => value.toLocaleString('en-US');

function maskedText(masked: number): string {
  if (!masked) return '';
  return masked === 1 ? ' 1 secret masked.' : ` ${count(masked)} secrets masked.`;
}

export function LearnPreview({ preview, onCli }: Readonly<{ preview: AgentLearnPreview; onCli: (cli: AgentCli) => void }>): ReactElement {
  const { cli, clis, account, provider, characters, tokens, masked, text } = preview;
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
      <p>
        With {account}. The text goes to {provider}.
      </p>
      <p>
        {count(characters)} characters, about {count(tokens)} tokens.{maskedText(masked)} One question with no tool and no file. It counts in the usage of that account; Axiboard cannot tell the exact cost. An answer can take a few minutes.
      </p>
      <details>
        <summary>Show the text that is sent</summary>
        <pre className="agp-learn-text">{text}</pre>
      </details>
    </div>
  );
}
