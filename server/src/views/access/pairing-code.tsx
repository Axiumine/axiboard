// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pairing code: its QR drawn in text, the link beside it, and where it reaches this computer.
import type { BoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { Message, Scroll, useTheme } from '../../ui/kit';
import { useKeysOf } from '../../ui/prefix';
import { useNow } from '../attempt';
import { qrLines, QR_INK, QR_PAPER } from './qr';
import { countdown, type Pairing } from './remote-model';
import type { usePhoneAccess } from './use-phone-access';

/** How long the code works: above it, so that it is seen with the code. */
function Heading({ pairing }: Readonly<{ pairing: Pairing }>): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  return <text fg={theme.text}>{`Scan it with the Axiboard app on your phone or tablet. It works once and expires in ${countdown(pairing.expiresAt, now)}.`}</text>;
}

function Words({ pairing }: Readonly<{ pairing: Pairing }>): ReactNode {
  const theme = useTheme();
  const zoom = useKeysOf('zoom');
  return (
    <box flexDirection="column" flexShrink={0}>
      <text fg={theme.muted}>{`Does it not fit? ${zoom} gives it the whole screen. On another computer, pair with the link instead: c sends it to your clipboard, and if it does not arrive, select it by hand (${zoom} first). Whoever has it can pair until then.`}</text>
      <text fg={theme.accent}>{pairing.link}</text>
      <text fg={theme.muted}>{`This computer: ${pairing.addresses.join(', ')}, port ${pairing.port}`}</text>
      {pairing.routes.length ? <text fg={theme.muted}>{`From the Internet: ${pairing.routes.join(', ')}`}</text> : null}
    </box>
  );
}

/** The lines above the code, which wrap in a narrow window. */
const ABOVE = 2;

/** The size of the box the code is drawn in, once it is laid out. */
function useRoom() {
  const ref = useRef<BoxRenderable>(null);
  const [room, setRoom] = useState({ width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY });
  const measure = (): void => {
    if (ref.current) setRoom({ width: ref.current.width, height: ref.current.height });
  };
  return { ref, room, measure };
}

/** A code that is not all on the screen cannot be scanned, and what says so under it is not on the screen either. */
function TooSmall({ lines, room }: Readonly<{ lines: readonly string[]; room: { width: number; height: number } }>): ReactNode {
  const zoom = useKeysOf('zoom');
  const rows = lines.length + ABOVE;
  const columns = lines.join('\n').indexOf('\n') + 1;
  if (rows <= room.height && columns <= room.width) return null;
  return <Message text={`The code does not fit here (${columns} columns, ${rows} rows): press ${zoom} when the side bar is in sight, make the window larger or the font smaller, or copy the link (c).`} tone="warning" />;
}

/** The keys while a code is shown. */
export function codeKeys(phone: Pick<ReturnType<typeof usePhoneAccess>, 'cancel'>, link: string, copy: (text: string) => void): KeyBinding[] {
  return [
    { key: 'escape', label: 'cancel code', run: () => phone.cancel() },
    { key: 'c', label: 'copy link', run: () => copy(link) },
  ];
}

export function PairingCode({ pairing, focused }: Readonly<{ pairing: Pairing; focused: boolean }>): ReactNode {
  const { ref, room, measure } = useRoom();
  const lines = qrLines(pairing.link);
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <TooSmall lines={lines} room={room} />
      <Scroll focused={focused}>
        <box flexDirection="column" flexShrink={0} paddingLeft={1}>
          <Heading pairing={pairing} />
          <box flexDirection="column" flexShrink={0}>
            {lines.map((line, at) => (
              <text key={at} fg={QR_INK} bg={QR_PAPER} wrapMode="none">
                {line}
              </text>
            ))}
          </box>
          <Words pairing={pairing} />
        </box>
      </Scroll>
    </box>
  );
}
