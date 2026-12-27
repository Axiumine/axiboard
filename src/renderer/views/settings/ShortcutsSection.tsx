// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Shortcuts: every command a shortcut can run
// (src/common/shortcuts/commands.ts), by group, with its keys (ShortcutRow.tsx).
// The main process keeps what the user changes and tells every window.
import * as React from 'react';
import { COMMANDS, GROUPS } from '../../../common/shortcuts/commands';
import type { CommandId } from '../../../common/shortcuts/commands';
import { shortcutChanges } from '../../app/shortcuts/bindings';
import { useValue } from '../../state/useStore';
import { confirmOnTarget } from '../../ui/overlay-target';
import { ShortcutRow } from './ShortcutRow';

export function ShortcutsSection(): React.ReactElement {
  const changes = useValue(shortcutChanges);
  const [recording, record] = React.useState<CommandId | null>(null);
  const resetAll = (): void => {
    if (confirmOnTarget('Reset all shortcuts?\n\nEvery command goes back to the keys it started with, or to none.')) void window.api.resetShortcuts();
  };
  return (
    <>
      {GROUPS.map((group) => (
        <div key={group} className="settings-section">
          <div className="settings-section-title">{group}</div>
          {COMMANDS.filter((command) => command.group === group).map((command) => (
            <ShortcutRow key={command.id} command={command} changes={changes} isRecording={recording === command.id} record={record} />
          ))}
        </div>
      ))}
      <div className="settings-section">
        <div className="settings-section-title">All shortcuts</div>
        <div className="settings-field">
          <div className="settings-field-info">
            <span className="settings-label">First keys</span>
            <div className="settings-description">These shortcuts are this computer's. The editor's own keys, Cmd/Ctrl+Arrows between sessions and the keys of a project's Files tab do not change.</div>
          </div>
          <div className="settings-field-control">
            <button type="button" className="settings-check-updates-btn" disabled={Object.keys(changes).length === 0} onClick={resetAll}>
              Reset all shortcuts
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
