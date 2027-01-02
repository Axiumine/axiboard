// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that go with the message, each with its name, its size, a small picture of a picture, and a way to take it
// off; and the small picture itself, which the messages show too.
import { byteSize } from '@axiboard/shared/files-tree';
import { useTerminalDimensions } from '@opentui/react';
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { useMemo, useState, type ReactNode } from 'react';
import { MOST_PICTURE_BYTES, WholeImage } from '../../ui/picture';
import { useTheme } from '../../ui/theme';
import { pastedPicture } from './chat-files';

/** The cells a small picture takes. */
const WIDE = 20;
const HIGH = 4;
/** Lower than this, the files are named alone: their pictures would push the conversation off the screen. */
const TALL = 32;
const MOST_SHOWN = 6;

/** The bytes of a picture given as a data address. */
export const bytesOfAddress = (address: string): Uint8Array => new Uint8Array(Buffer.from(address.slice(address.indexOf(',') + 1), 'base64'));

/** A picture in a few cells; words where it cannot be drawn. A click on it opens it, when there is a way. */
export function Thumbnail({ bytes, onPress }: Readonly<{ bytes: Uint8Array; onPress?: (() => void) | undefined }>): ReactNode {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  const words = <text fg={theme.muted}>[image]</text>;
  return (
    <box width={WIDE} height={HIGH} flexShrink={0} flexDirection="column" onMouseDown={() => onPress?.()}>
      {failed ? words : <WholeImage bytes={bytes} instead={words} flexGrow={1} flexShrink={1} minHeight={1} onError={() => setFailed(true)} />}
    </box>
  );
}

/** The size of a file, and its bytes when it is a picture small enough to draw; nothing of one that is gone. */
function infoOf(path: string): { size: string; picture: Uint8Array | null } {
  try {
    const { size } = statSync(path);
    const picture = size <= MOST_PICTURE_BYTES ? pastedPicture(readFileSync(path)) : null;
    return { size: byteSize(size), picture: picture ? new Uint8Array(picture.bytes) : null };
  } catch {
    return { size: 'gone', picture: null };
  }
}

function Attached({ path, pictured, onRemove }: Readonly<{ path: string; pictured: boolean; onRemove: () => void }>): ReactNode {
  const theme = useTheme();
  const { size, picture } = useMemo(() => infoOf(path), [path]);
  return (
    <box flexDirection="column" flexShrink={0} marginRight={2}>
      {pictured && picture ? <Thumbnail bytes={picture} /> : null}
      <box flexDirection="row" flexShrink={0}>
        <text flexShrink={0} wrapMode="none" fg={theme.text}>
          {`⎘ ${basename(path)} · ${size} `}
        </text>
        <box flexShrink={0} onMouseDown={onRemove}>
          <text fg={theme.danger}>✕</text>
        </box>
      </box>
    </box>
  );
}

export function AttachmentStrip({ paths, onRemove }: Readonly<{ paths: readonly string[]; onRemove: (path: string) => void }>): ReactNode {
  const theme = useTheme();
  const { height } = useTerminalDimensions();
  if (!paths.length) return null;
  return (
    <box flexDirection="row" flexWrap="wrap" flexShrink={0} paddingLeft={1}>
      {paths.slice(0, MOST_SHOWN).map((path) => (
        <Attached key={path} path={path} pictured={height >= TALL} onRemove={() => onRemove(path)} />
      ))}
      {paths.length > MOST_SHOWN ? <text fg={theme.muted}>{`+${paths.length - MOST_SHOWN} more: ctrl+g removes one`}</text> : null}
    </box>
  );
}
