// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone of a session's Chat and terminal: a click opens it, another
// ends it. It is there once an engine is downloaded (Settings › Voice).
import type * as React from 'react';
import { showKeys } from '../../../common/shortcuts/keys';
import { keysNow, shortcutChanges } from '../../app/shortcuts/bindings';
import { useValue } from '../../state/useStore';
import { platformIsMac } from '../../terminal/platform';
import { Icon } from '../../ui/Icon';
import { dictating, toggleDictation } from './dictate';
import { useListening } from './use-listening';

/** What a click does now, and the keys that do it for as long as they are held. */
function titleOf(isOpen: boolean): string {
  if (isOpen) return 'Stop dictating';
  const keys = keysNow('dictate');
  return keys ? `Dictate (hold ${showKeys(keys, platformIsMac())})` : 'Dictate';
}

export function DictateButton({ sessionId, className = 'chat-attach' }: Readonly<{ sessionId: string; className?: string }>): React.ReactElement | null {
  const listening = useListening();
  const now = useValue(dictating);
  useValue(shortcutChanges);
  if (!listening?.hasEngine) return null;
  const isOpen = now !== null && 'sessionId' in now && now.sessionId === sessionId;
  return (
    <button
      type="button"
      className={`${className} dictate-btn`}
      aria-label="Dictate"
      aria-pressed={isOpen}
      title={titleOf(isOpen)}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        toggleDictation(sessionId);
      }}
    >
      <Icon name="mic" size={16} />
    </button>
  );
}
