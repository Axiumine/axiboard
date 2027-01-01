// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A picture from a file's bytes, drawn by OpenTUI: with Kitty graphics or Sixel where the terminal says it has them,
// else with half blocks (in tmux with half blocks, unless OPENTUI_IMAGE_PROTOCOL says sixel). It draws PNG, JPEG, WebP
// and GIF (its first frame): SVG, BMP, ICO and AVIF need a decoder that is not in the packages. The decoded picture is
// the renderable's, which frees it when it goes.
//
//   <Picture base64={file.base64} name="logo.png" />
//
// It fills the room its parent gives it, a pane or a few cells, and keeps the proportions.
import { ImageError } from '@opentui/core';
import { useMemo, useState, type ReactNode } from 'react';
import { byteSize } from '@axiboard/shared/files-tree';
import { Message } from './state';

export interface PictureProps {
  /** The file's bytes as the engine gives them (read-project-file, read-listed-file). */
  readonly base64: string;
  readonly name: string;
  /** What stands in its place when it cannot be drawn, told why. Without it: the reason, the name, type and size. */
  readonly fallback?: ((reason: string) => ReactNode) | undefined;
  /** More lines under a picture that is drawn. */
  readonly children?: ReactNode;
}

/** The largest file that is decoded: what the engine sends of a picture (src/main/remote-files.ts). */
export const MOST_PICTURE_BYTES = 8 * 1024 * 1024;

const UNREADABLE = 'The terminal cannot show this file.';
const TOO_LARGE = 'The picture is too large to draw.';

/** The first bytes of each format that is drawn. */
const FORMATS = [
  { format: 'PNG', starts: /^\u0089PNG/ },
  { format: 'JPEG', starts: /^\u00ff\u00d8\u00ff/ },
  { format: 'GIF', starts: /^GIF8/ },
  { format: 'WebP', starts: /^RIFF[\s\S]{4}WEBP/ },
] as const;

const formatOf = (bytes: Uint8Array): string | undefined => {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  return FORMATS.find(({ starts }) => starts.test(head))?.format;
};

/** 'PNG picture'; for a format that is not drawn, the name's extension. */
function typeOf(name: string, format: string | undefined): string {
  if (format !== undefined) return `${format} picture`;
  const dot = name.lastIndexOf('.');
  return dot < 0 ? 'Picture' : `${name.slice(dot + 1).toUpperCase()} picture`;
}

function refusalOf(size: number, format: string | undefined): string | undefined {
  if (format === undefined) return UNREADABLE;
  return size > MOST_PICTURE_BYTES ? TOO_LARGE : undefined;
}

/** OpenTUI takes pictures up to 16384 pixels a side and 25 million in all. */
const failureOf = (error: unknown): string => (error instanceof ImageError && (error.code === 'dimension-limit' || error.code === 'memory-limit') ? TOO_LARGE : UNREADABLE);

/** What came of reading the bytes: the picture's pixels, or why it is not drawn. */
interface Outcome {
  readonly of: Uint8Array;
  readonly pixels?: string;
  readonly failed?: string;
}

export function Picture({ base64, name, fallback, children }: PictureProps): ReactNode {
  // The same array while the file is the same: the renderable decodes what is new to it.
  const bytes = useMemo(() => new Uint8Array(Buffer.from(base64, 'base64')), [base64]);
  const [outcome, setOutcome] = useState<Outcome>();
  const read = outcome?.of === bytes ? outcome : undefined;
  const format = formatOf(bytes);
  const reason = refusalOf(bytes.length, format) ?? read?.failed;
  const caption = [name, typeOf(name, format), byteSize(bytes.length), read?.pixels].filter(Boolean).join(' · ');
  if (reason !== undefined) return fallback ? fallback(reason) : <Message text={`${reason} ${caption}`} tone="warning" />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <image source={bytes} fit="fit" flexGrow={1} flexShrink={1} minHeight={1} onLoad={(image) => setOutcome({ of: bytes, pixels: `${image.width} × ${image.height}` })} onError={(error) => setOutcome({ of: bytes, failed: failureOf(error) })} />
      <Message text={caption} />
      {children}
    </box>
  );
}
