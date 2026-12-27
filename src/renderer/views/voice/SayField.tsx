// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where something is typed to the voice. An answer counts from when it was
// begun: a yes begun before the question was there is not one to it.
import { useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { MicrophoneButton } from './MicrophoneButton';

export function SayField({ onSay }: Readonly<{ onSay: (text: string, startedAt: number) => void }>): ReactElement {
  const [text, setText] = useState('');
  const startedAt = useRef(0);
  const change = (next: string): void => {
    if (!text) startedAt.current = Date.now();
    setText(next);
  };
  const say = (): void => {
    if (!text.trim()) return;
    onSay(text, startedAt.current);
    setText('');
  };
  return (
    <form
      className="voice-say"
      onSubmit={(event) => {
        event.preventDefault();
        say();
      }}
    >
      <input
        type="text"
        className="ws-input"
        value={text}
        spellCheck={false}
        maxLength={4000}
        aria-label="Tell Axiboard what to do"
        placeholder="Tell Axiboard what to do"
        onChange={(event) => {
          change(event.target.value);
        }}
      />
      <MicrophoneButton />
      <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary" disabled={!text.trim()}>
        Send
      </button>
    </form>
  );
}
