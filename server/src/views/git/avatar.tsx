// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An author's picture in two cells, where the settings ask for pictures: drawn where the terminal draws images (Kitty,
// Sixel), else the initial of the address on a colour of its own, and nothing is fetched. The computer finds and keeps
// the pictures, as it does for the window.
//
//   <Avatar id={id} folder={folder} email={row.authorEmail} />
import { CliRenderEvents, resolveImageRenderProtocol } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { textOf } from '@axiboard/shared/text-of';
import { useEffect, useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { usePicturesOff, WholeImage } from '../../ui/picture';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { attempt, refused } from './failure';

/** What was asked for while the program runs: one address is asked once. */
const pictures = new Map<string, Promise<Uint8Array | null>>();

/** "Clear Avatar Cache": the computer's pictures, and what was read of them here. */
export async function clearAvatars(link: Link, dialogs: Dialogs): Promise<void> {
  if (!(await attempt(dialogs, 'Avatar cache', async () => refused(await link.request('clear-git-graph-avatar-cache'))))) return;
  pictures.clear();
  dialogs.notice('Avatar cache cleared');
}

interface Author {
  readonly id: string;
  readonly folder: string;
  readonly email: string;
}

async function read(link: Link, { id, folder, email }: Author): Promise<Uint8Array | null> {
  const answer = await link.computer('get-git-graph-avatar-url', id, folder, email);
  return answer.picture ? new Uint8Array(Buffer.from(answer.picture, 'base64')) : null;
}

function pictureOf(link: Link, author: Author): Promise<Uint8Array | null> {
  const key = `${author.id}\n${author.folder}\n${author.email}`;
  const kept = pictures.get(key) ?? read(link, author).catch(() => null);
  pictures.set(key, kept);
  return kept;
}

function useDrawsPictures(): boolean {
  const renderer = useRenderer();
  const [, redraw] = useState(0);
  const off = usePicturesOff();
  // Each picture on screen listens, and there are more rows than an emitter takes without a warning on the screen.
  useState(() => renderer.setMaxListeners(Number.POSITIVE_INFINITY));
  // The terminal may say what it can after the first screen.
  useEffect(() => {
    const again = (): void => redraw((turn) => turn + 1);
    renderer.on(CliRenderEvents.CAPABILITIES, again);
    return () => {
      renderer.off(CliRenderEvents.CAPABILITIES, again);
    };
  }, [renderer]);
  return !off && resolveImageRenderProtocol('auto', renderer.capabilities, renderer.resolution !== null) !== 'blocks';
}

function Initial({ email }: Readonly<{ email: string }>): ReactNode {
  const theme = useTheme();
  const colors = [theme.accent, theme.ok, theme.warning, theme.info, theme.danger];
  const sum = Array.from(email).reduce((total, char) => total + Number(char.codePointAt(0)), 0);
  const letter = plainText(email.trim()).charAt(0).toUpperCase() || '?';
  return <text fg={theme.background} bg={textOf(colors[sum % colors.length])}>{`${letter} `}</text>;
}

export function Avatar({ id, folder, email }: Author): ReactNode {
  const { link } = useShell();
  const draws = useDrawsPictures();
  const [picture, setPicture] = useState<Uint8Array | null>(null);
  useEffect(() => {
    let here = true;
    if (draws && email) {
      void pictureOf(link, { id, folder, email }).then((bytes) => {
        if (here) setPicture(bytes);
      });
    }
    return () => {
      here = false;
    };
  }, [draws, link, id, folder, email]);
  return (
    <box width={3} height={1} flexShrink={0} flexDirection="row">
      {draws && picture ? <WholeImage bytes={picture} instead={<Initial email={email} />} width={2} height={1} /> : <Initial email={email} />}
    </box>
  );
}
