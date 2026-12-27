// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Copy of the Chat: a message's text, or a code block's.
import { useEffect, useState } from 'react';

/** Copies `text`; says so for a moment. `label` names the button for a screen reader. */
export function CopyButton({ text, label = 'Copy text' }: Readonly<{ text: string; label?: string }>) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="chat-copy"
      aria-label={copied ? 'Copied' : label}
      onClick={() => {
        void Promise.resolve(window.api.writeClipboard(text)).then(
          () => setCopied(true),
          () => {},
        );
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}
