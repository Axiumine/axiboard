// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone of the voice's panel: a click opens it for one command,
// another closes it. With no engine to hear with, the sign of the microphone
// says what is missing (src/main/listening/service.ts).
import type { ReactElement } from 'react';
import { showKeys } from '../../../common/shortcuts/keys';
import { platformIsMac } from '../../terminal/platform';
import { Icon } from '../../ui/Icon';
import { useListening } from '../listening/use-listening';

export function MicrophoneButton(): ReactElement | null {
  const now = useListening();
  if (!now) return null;
  const { shortcut, state } = now;
  const isOpen = state.mode === 'command';
  const speak = shortcut.isOn ? `Speak (${showKeys(shortcut.keys, platformIsMac())}, from any app)` : 'Speak';
  return (
    <button
      type="button"
      className="ws-btn ws-btn--sm voice-microphone"
      aria-label="Speak"
      aria-pressed={isOpen}
      title={isOpen ? 'Close the microphone' : speak}
      onClick={() => {
        void (isOpen ? window.api.closeMicrophone() : window.api.openVoiceCommand());
      }}
    >
      <Icon name="mic" size={14} />
    </button>
  );
}
