// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shortcut of an action, recorded as Settings › Shortcuts records one.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { showKeys } from '../../../common/shortcuts/keys';
import { platformIsMac } from '../../terminal/platform';
import { Recorder } from '../settings/ShortcutRow';

export function ShortcutField({ keys, onChange }: Readonly<{ keys: string; onChange: (keys: string) => void }>): ReactElement {
  const [isRecording, setRecording] = useState(false);
  if (isRecording) {
    const pressed = (next: string): void => {
      setRecording(false);
      onChange(next);
    };
    return <Recorder pressed={pressed} cancel={() => setRecording(false)} />;
  }
  return (
    <>
      <kbd className={keys ? 'shortcut-keys' : 'shortcut-keys none'}>{keys ? showKeys(keys, platformIsMac()) : 'Not set'}</kbd>
      <button type="button" className="ws-btn ws-btn--sm agp-record" onClick={() => setRecording(true)}>
        {keys ? 'Change' : 'Set'}
      </button>
      {keys ? (
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => onChange('')}>
          Remove
        </button>
      ) : null}
    </>
  );
}
