// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Claude Code: the Claude accounts.
import * as React from 'react';
import { useState } from 'react';

import { claudeAccounts, loadClaudeAccounts } from '../../state/claude-accounts';
import type { ClaudeAccount } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { ClaudeFolderField, addClaudeFolder } from '../claude-account/ClaudeDirPicker';
import { maybe } from '../../../common/maybe';
import { textIn } from '../../../common/unknown-values';

type Run = (action: () => Promise<unknown>) => void;

/** One account: its folder, and the button that forgets it (never the default one). */
function AccountRow({ account, run }: Readonly<{ account: ClaudeAccount; run: Run }>): React.ReactElement {
  return (
    <div className="claude-account-option">
      <span className="claude-account-name" title={account.dir}>
        {account.label}
      </span>
      {account.signedIn ? null : <span className="claude-account-note">not signed in</span>}
      {account.id === 'default' ? null : (
        <button
          type="button"
          className="add-project-browse-btn"
          title="Stop using this folder; its files stay"
          onClick={() =>
            run(async () => {
              const result = maybe(await window.api.forgetClaudeFolder(account.id));
              if (!result?.ok) throw new Error(result?.error || 'The folder could not be forgotten.');
              await loadClaudeAccounts();
            })
          }
        >
          Forget
        </button>
      )}
    </div>
  );
}

/** The folder of another account, and the button that adds it. */
function AddFolder({ run }: Readonly<{ run: Run }>): React.ReactElement {
  const [folder, setFolder] = useState('');
  return (
    <div className="claude-account-add">
      <ClaudeFolderField value={folder} onChange={setFolder} />
      <button
        type="button"
        className="add-project-browse-btn"
        disabled={!folder.trim()}
        onClick={() =>
          run(async () => {
            await addClaudeFolder(folder);
            setFolder('');
          })
        }
      >
        Add
      </button>
    </div>
  );
}

/** The Claude accounts: a folder each, learned from the sessions or added here. */
function ClaudeFolders(): React.ReactElement {
  const accounts = useValue(claudeAccounts);
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<unknown>): void => {
    setError(null);
    action().catch((err: unknown) => setError(textIn(err)));
  };
  return (
    <div className="settings-section" id="sv-claude-folders">
      <div className="settings-section-title">Claude accounts</div>
      <div className="settings-field settings-field-wide">
        <div className="settings-field-info">
          <span className="settings-label">Folders</span>
          <div className="settings-description">
            Claude Code keeps one account in each folder (<code>CLAUDE_CONFIG_DIR</code>). Axiboard shows the conversations, the usage and the stats of them all. Choose one in a project’s menu, or when a session starts.
          </div>
        </div>
        <div className="claude-account-list">
          {accounts.map((account) => (
            <AccountRow key={account.id} account={account} run={run} />
          ))}
          <AddFolder run={run} />
          {error ? (
            <div className="settings-notice" role="alert">
              {error}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ClaudeSection(): React.ReactElement {
  return <ClaudeFolders />;
}
