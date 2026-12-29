// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pairing code: its QR drawn in text, the link beside it, and where it reaches this computer.
import type { ReactNode } from 'react';
import { Scroll, useTheme } from '../../ui/kit';
import { useNow } from '../attempt';
import { qrLines, QR_INK, QR_PAPER } from './qr';
import { countdown, type Pairing } from './remote-model';

function Words({ pairing }: { pairing: Pairing }): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  return (
    <box flexDirection="column" flexShrink={1} flexGrow={1} minWidth={24} paddingLeft={2}>
      <text fg={theme.text}>{`Scan it with the Axiboard app on your phone or tablet. The code works once and expires in ${countdown(pairing.expiresAt, now)}.`}</text>
      <text fg={theme.muted}>On another computer, pair with the link instead: whoever has it can pair until then.</text>
      <text fg={theme.accent}>{pairing.link}</text>
      <text fg={theme.muted}>{`This computer: ${pairing.addresses.join(', ')}, port ${pairing.port}`}</text>
      {pairing.routes.length ? <text fg={theme.muted}>{`From the Internet: ${pairing.routes.join(', ')}`}</text> : null}
    </box>
  );
}

export function PairingCode({ pairing, focused }: { pairing: Pairing; focused: boolean }): ReactNode {
  return (
    <Scroll focused={focused}>
      <box flexDirection="row" flexWrap="wrap" flexShrink={0}>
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
