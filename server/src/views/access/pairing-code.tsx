// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pairing code: its QR drawn in text, the link beside it, and where it reaches this computer.
import type { ReactNode } from 'react';
import { Scroll, useTheme } from '../../ui/kit';
import { useNow } from '../attempt';
import { qrLines, QR_INK, QR_PAPER } from './qr';
import { countdown, type Pairing } from './remote-model';

/** How long the code works: above it, so that it is seen with the code. */
function Heading({ pairing }: Readonly<{ pairing: Pairing }>): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  return <text fg={theme.text}>{`Scan it with the Axiboard app on your phone or tablet. It works once and expires in ${countdown(pairing.expiresAt, now)}.`}</text>;
}

function Words({ pairing }: Readonly<{ pairing: Pairing }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      <text fg={theme.muted}>Does it not fit? ctrl+] z gives it the whole screen. On another computer, pair with the link instead (c copies it): whoever has it can pair until then.</text>
      <text fg={theme.accent}>{pairing.link}</text>
      <text fg={theme.muted}>{`This computer: ${pairing.addresses.join(', ')}, port ${pairing.port}`}</text>
      {pairing.routes.length ? <text fg={theme.muted}>{`From the Internet: ${pairing.routes.join(', ')}`}</text> : null}
    </box>
  );
}

export function PairingCode({ pairing, focused }: Readonly<{ pairing: Pairing; focused: boolean }>): ReactNode {
  return (
    <Scroll focused={focused}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        <Heading pairing={pairing} />
        <box flexDirection="column" flexShrink={0}>
          {qrLines(pairing.link).map((line, at) => (
            <text key={at} fg={QR_INK} bg={QR_PAPER} wrapMode="none">
              {line}
            </text>
          ))}
        </box>
        <Words pairing={pairing} />
      </box>
    </Scroll>
  );
}
