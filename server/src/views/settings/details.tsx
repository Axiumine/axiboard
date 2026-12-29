// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Under a list of settings: where the selected one is, what it does, and how its last change went.
import type { SaveNote } from '@axiboard/shared/settings-fields';
import type { ReactNode } from 'react';
import { useTheme } from '../../ui/theme';

export interface DetailsProps {
  readonly where: string;
  readonly help: string;
  readonly note: SaveNote | undefined;
  /** A line between the help and the note. */
  readonly extra?: string | undefined;
}

function Note({ note }: { readonly note: SaveNote }): ReactNode {
  const theme = useTheme();
  if ('error' in note) return <text fg={theme.danger}>{note.error}</text>;
  return <text fg={theme.ok}>✓ Saved</text>;
}

export function Details({ where, help, note, extra }: DetailsProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0} border={['top']} borderColor={theme.border} paddingLeft={1} paddingRight={1}>
      <text fg={theme.accent}>{where}</text>
      {help ? <text fg={theme.muted}>{help}</text> : null}
      {extra ? <text fg={theme.text}>{extra}</text> : null}
      {note ? <Note note={note} /> : null}
    </box>
  );
}
