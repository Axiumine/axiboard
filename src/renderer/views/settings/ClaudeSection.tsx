// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Claude Code: what Axiboard adds to Claude Code's own settings.
// Not a setting of the app: the switch shows what Claude's settings file has,
// and changes it as it is clicked.
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';

import { claudeAccounts, loadClaudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { ClaudeFolderField, addClaudeFolder } from '../claude-account/ClaudeDirPicker';

type SideAnswers = { on: boolean; file: string; error?: string };
type Api = { getSideAnswers?(): Promise<SideAnswers>; setSideAnswers?(on: boolean): Promise<SideAnswers> };
const api = (): Api | undefined => (window as unknown as { api?: Api }).api;

/** The Claude accounts: a folder each, learned from the sessions or added here. */
function ClaudeFolders(): React.ReactElement {
  const accounts = useValue(claudeAccounts);
  const [folder, setFolder] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<unknown>): void => {
    setError(null);
    action().catch((err: Error) => setError(err.message));
  };
  return (
    <div className="settings-section" id="sv-claude-folders">
      <div className="settings-section-title">Claude accounts</div>
      <div className="settings-field settings-field-wide">
        <div className="settings-field-info">
          <span className="settings-label">Folders</span>
          <div className="settings-description">Claude Code keeps one account in each folder (<code>CLAUDE_CONFIG_DIR</code>). Axiboard shows the conversations, the usage and the stats of them all. Choose one in a project’s menu, or when a session starts.</div>
        </div>
        <div className="claude-account-list">
          {accounts.map(account => (
            <div key={account.id} className="claude-account-option">
              <span className="claude-account-name" title={account.dir}>{account.label}</span>
              {account.signedIn ? null : <span className="claude-account-note">not signed in</span>}
              {account.id === 'default' ? null : (
                <button type="button" className="add-project-browse-btn" title="Stop using this folder; its files stay" onClick={() => run(async () => {
                  const result = await window.api.forgetClaudeFolder(account.id) as { ok?: boolean; error?: string };
                  if (!result?.ok) throw new Error(result?.error || 'The folder could not be forgotten.');
                  await loadClaudeAccounts();
                })}>Forget</button>
              )}
            </div>
          ))}
          <div className="claude-account-add">
            <ClaudeFolderField value={folder} onChange={setFolder} />
            <button type="button" className="add-project-browse-btn" disabled={!folder.trim()} onClick={() => run(async () => { await addClaudeFolder(folder); setFolder(''); })}>Add</button>
          </div>
          {error ? <div className="settings-notice" role="alert">{error}</div> : null}
        </div>
      </div>
    </div>
  );
}

export function ClaudeSection(): React.ReactElement {
  const accounts = useValue(claudeAccounts);
  const [state, setState] = useState<SideAnswers | null>(null);
  const [saving, setSaving] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  // Read when the tab is first shown, not at every opening of the Settings.
  useEffect(() => {
    let live = true;
    const read = () => void Promise.resolve(api()?.getSideAnswers?.()).then((now) => { if (live && now) setState(now); }, () => {});
    const pane = section.current?.closest<HTMLElement>('.settings-pane');
    if (!pane?.hidden) {
      read();
      return () => { live = false; };
    }
    const shown = new MutationObserver(() => {
      if (pane.hidden) return;
      shown.disconnect();
      read();
    });
    shown.observe(pane, { attributes: true, attributeFilter: ['hidden'] });
    return () => { live = false; shown.disconnect(); };
  }, []);
  const change = (on: boolean) => {
    setSaving(true);
    void Promise.resolve(api()?.setSideAnswers?.(on))
      .then((read) => { if (read) setState(read); }, (err: Error) => setState((was) => was && { ...was, error: err.message }))
      .finally(() => setSaving(false));
  };
  return (
    <>
    <ClaudeFolders />
    <div className="settings-section" ref={section}>
      <div className="settings-section-title">Side questions</div>
      <div className="settings-field">
        <div className="settings-field-info">
          <span className="settings-label">Save /btw answers</span>
          <div className="settings-description">
            Keeps the answer of each side question, shown in the chat under its question. Adds a hook to <code>~/.claude/settings.json</code>{accounts.length > 1 ? <> and to the <code>settings.json</code> of the other accounts</> : null}, for every Claude Code session on this computer; turning this off takes only that hook away. Sessions already open may need a restart. Claude Code does not document this, so one of its updates may stop it.
            {state ? <> Answers are saved in <code>{state.file}</code>.</> : null}
          </div>
          {state?.error ? <div className="settings-notice" role="alert">{state.error}</div> : null}
        </div>
        <div className="settings-field-control">
          <label className="settings-toggle">
            <input type="checkbox" id="sv-btw-answers" aria-label="Save /btw answers" checked={!!state?.on} disabled={!state || saving} onChange={(e) => change(e.target.checked)} />
            <span className="settings-toggle-slider"></span>
          </label>
        </div>
      </div>
    </div>
    </>
  );
}
