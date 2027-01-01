// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A web address the Overview opens: a terminal has no browser of its own, so it is shown as a link the user's terminal
// can open (OSC 8), and copied with Enter.
import type { ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useKeys } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';

/** An address as one line with no control character: what is shown, what the link opens and what is copied. */
export const addressOf = (url: string): string => plainText(url).replaceAll('\n', '');

export function LinkBox({ url, focused, onClose }: Readonly<{ url: string; focused: boolean; onClose: () => void }>): ReactNode {
  const theme = useTheme();
  const copy = useCopy();
  const address = addressOf(url);
  useKeys(focused, [
    { key: 'return', label: 'copy the address', run: () => copy(address) },
    { key: 'escape', label: 'close', run: onClose },
  ]);
  return (
    // As high as the address takes: a long one is read to its end.
    <box position="absolute" bottom={0} left={0} width="100%" zIndex={30} flexDirection="column" backgroundColor={theme.raised}>
      <text fg={theme.muted} wrapMode="none">
        {' Enter copies the address · esc closes'}
      </text>
      <text wrapMode="char">
        <a href={address}>{address}</a>
      </text>
    </box>
  );
}
