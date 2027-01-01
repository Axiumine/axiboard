// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reads the next key pressed, as the desktop records a shortcut. Nothing else gets it; Esc cancels.
import type { KeyEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { keyName } from '../../ui/hooks';
import { Message } from '../../ui/state';

interface RecorderProps {
  readonly text: string;
  readonly onKey: (pressed: string) => void;
  readonly onCancel: () => void;
}

export function Recorder({ text, onKey, onCancel }: RecorderProps): ReactNode {
  const renderer = useRenderer();
  const latest = useRef({ onKey, onCancel });
  latest.current = { onKey, onCancel };
  useEffect(() => {
    const take = (event: KeyEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.name === 'escape') latest.current.onCancel();
      else latest.current.onKey(keyName(event));
    };
    renderer.keyInput.prependListener('keypress', take);
    return () => {
      renderer.keyInput.off('keypress', take);
    };
  }, [renderer]);
  return <Message text={text} tone="accent" />;
}
