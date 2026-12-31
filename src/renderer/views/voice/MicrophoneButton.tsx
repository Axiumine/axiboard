// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone of the voice's panel: a click opens it for one command,
// another closes it. With no engine to hear with, the first click brings the
// suggested one, or says that one has to be chosen (listening/first-engine.ts).
import type { ReactElement } from 'react';
import { showKeys } from '../../../common/shortcuts/keys';
import { platformIsMac } from '../../terminal/platform';
import { Icon } from '../../ui/Icon';
import { bringFirstEngine } from '../listening/first-engine';
import { useListening } from '../listening/use-listening';

/** A click, with an engine to hear with. */
const toggle = (isOpen: boolean): Promise<void> => (isOpen ? window.api.closeMicrophone() : window.api.openVoiceCommand());

export function MicrophoneButton(): ReactElement | null {
  const now = useListening();
  if (!now) return null;
  const { shortcut, state, hasEngine } = now;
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
        void (hasEngine ? toggle(isOpen) : bringFirstEngine());
      }}
    >
      <Icon name="mic" size={14} />
    </button>
  );
}
